/**
 * Dedicated Web Worker for client-side PDF manipulation
 * (merge, organize, rotate, split, blank pages, image-to-PDF, page numbers, watermark, metadata).
 * Keeps loaded source PDFs and image buffers in worker memory so exports never re-transfer files.
 */

import {
	PDFDocument,
	StandardFonts,
	clip,
	degrees,
	endPath,
	popGraphicsState,
	pushGraphicsState,
	rectangle,
	rgb,
	type PDFFont,
	type PDFImage,
	type PDFPage,
	type RGB
} from 'pdf-lib';
import { zipSync } from 'fflate';
import {
	DEFAULT_EXPORT_ENHANCEMENTS,
	DEFAULT_IMAGE_LAYOUT,
	PAPER_SIZES_PT,
	type ExportEnhancements,
	type ImageLayoutOptions,
	type ImageOverrideSpec,
	type PageNumberColor,
	type PageNumberOptions,
	type PdfMetadataOptions,
	type PdfWorkerRequest,
	type PdfWorkerResponse,
	type SupportedImageMime,
	type WatermarkColor,
	type WatermarkOptions,
	type WorkerPageSpec
} from '../types/pdf';
import { normalizeRotation } from '../utils/format';

interface WorkerScope {
	onmessage: ((event: MessageEvent<PdfWorkerRequest>) => void) | null;
	postMessage: (message: PdfWorkerResponse, transfer?: Transferable[]) => void;
}

const ctx = self as unknown as WorkerScope;

interface StoredSourceDoc {
	name: string;
	doc: PDFDocument;
}

interface StoredSourceImage {
	name: string;
	mimeType: SupportedImageMime;
	width: number;
	height: number;
	originalBuffer: ArrayBuffer;
	compactBuffer: ArrayBuffer | null;
}

interface IndexedPageSlot extends WorkerPageSpec {
	outPos: number;
}

interface VisualPageGeometry {
	visualW: number;
	visualH: number;
	baseTextAngle: number;
	toPdfCoords: (u: number, v: number) => { x: number; y: number };
}

class ExportCancelledError extends Error {
	constructor() {
		super('Export cancelled.');
		this.name = 'ExportCancelledError';
	}
}

const sourceDocs = new Map<string, StoredSourceDoc>();
const sourceImages = new Map<string, StoredSourceImage>();

/** Sequential promise queue prevents race conditions between load, export, and reset commands. */
let taskQueue: Promise<void> = Promise.resolve();

/** Monotonic export sequence counters allow immediate cooperative cancellation outside taskQueue. */
let nextExportSeq = 0;
let cancelRequestedSeq = 0;

function yieldToEventLoop(): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
}

function assertNotCancelled(isCancelled?: () => boolean): void {
	if (isCancelled?.()) {
		throw new ExportCancelledError();
	}
}

function formatErrorMessage(err: unknown): string {
	if (err instanceof Error) {
		const isEncrypted =
			err.name === 'EncryptedPDFError' || /encrypted|password/i.test(err.message);
		if (isEncrypted) {
			return 'Encrypted or password-protected PDFs are not supported yet.';
		}
		return err.message;
	}
	return 'An unexpected error occurred while processing the PDF.';
}

function postError(requestId: string, error: string, sourceId?: string): void {
	ctx.postMessage({
		type: 'error',
		requestId,
		error,
		sourceId
	});
}

function ensureUniquePdfFilename(rawName: string, usedNames: Set<string>): string {
	const trimmed = rawName.trim() || 'document';
	const withExt = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
	if (!usedNames.has(withExt)) {
		usedNames.add(withExt);
		return withExt;
	}

	const base = withExt.slice(0, -4);
	let counter = 1;
	while (usedNames.has(`${base} (${counter}).pdf`)) {
		counter++;
	}

	const finalName = `${base} (${counter}).pdf`;
	usedNames.add(finalName);
	return finalName;
}

function getPaperDimensions(
	imgWidth: number,
	imgHeight: number,
	layout: ImageLayoutOptions
): { pageWidth: number; pageHeight: number; marginPt: number } {
	const marginPt = layout.margin === 'small' ? 24 : layout.margin === 'medium' ? 42 : 0;

	if (layout.pageSize === 'fit') {
		const maxSide = Math.max(imgWidth, imgHeight, 1);
		// Cap Fit page points at A4 height (841.89 pt) while keeping full embedded pixel resolution
		const scale = maxSide > PAPER_SIZES_PT.a4.height ? PAPER_SIZES_PT.a4.height / maxSide : 1;
		return {
			pageWidth: Math.max(1, imgWidth * scale) + marginPt * 2,
			pageHeight: Math.max(1, imgHeight * scale) + marginPt * 2,
			marginPt
		};
	}

	const preset = layout.pageSize === 'letter' ? PAPER_SIZES_PT.letter : PAPER_SIZES_PT.a4;
	const baseW = preset.width;
	const baseH = preset.height;
	const isLandscape =
		layout.orientation === 'landscape' ||
		(layout.orientation === 'auto' && imgWidth > imgHeight);

	return {
		pageWidth: isLandscape ? baseH : baseW,
		pageHeight: isLandscape ? baseW : baseH,
		marginPt
	};
}

/**
 * Strips or replaces characters that cannot be encoded by PDF StandardFonts (WinAnsi),
 * preventing hard export crashes when users type emoji or unsupported symbols.
 */
function sanitizeWinAnsiText(font: PDFFont, rawText: string): string {
	try {
		font.widthOfTextAtSize(rawText, 10);
		return rawText;
	} catch {
		let safe = '';
		for (const char of rawText) {
			try {
				font.widthOfTextAtSize(char, 10);
				safe += char;
			} catch {
				safe += '?';
			}
		}
		return safe;
	}
}

function resolvePageNumberColor(color: PageNumberColor): RGB {
	switch (color) {
		case 'black':
			return rgb(0, 0, 0);
		case 'gray':
			return rgb(0.45, 0.45, 0.45);
		case 'slate':
		default:
			return rgb(0.28, 0.33, 0.41);
	}
}

function resolveWatermarkColor(color: WatermarkColor): RGB {
	switch (color) {
		case 'red':
			return rgb(0.8, 0.16, 0.16);
		case 'indigo':
			return rgb(0.31, 0.27, 0.9);
		case 'slate':
			return rgb(0.28, 0.33, 0.41);
		case 'gray':
		default:
			return rgb(0.5, 0.5, 0.5);
	}
}

/**
 * Computes visual upright dimensions and a coordinate mapper from viewer space (u right, v up)
 * back into raw PDF page coordinates, respecting /CropBox origin and /Rotate (0/90/180/270 CW).
 */
function getVisualPageGeometry(page: PDFPage): VisualPageGeometry {
	const media = page.getMediaBox();
	const crop = page.getCropBox();

	const x0 = Math.max(media.x, crop.x);
	const y0 = Math.max(media.y, crop.y);
	const x1 = Math.min(media.x + media.width, crop.x + crop.width);
	const y1 = Math.min(media.y + media.height, crop.y + crop.height);
	const box = x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : media;

	const bx = box.x;
	const by = box.y;
	const bw = box.width;
	const bh = box.height;

	const snapped = Math.round(normalizeRotation(page.getRotation().angle) / 90) * 90;
	const angle = normalizeRotation(snapped);

	if (angle === 90) {
		return {
			visualW: bh,
			visualH: bw,
			baseTextAngle: 90,
			toPdfCoords: (u, v) => ({ x: bx + bw - v, y: by + u })
		};
	}

	if (angle === 180) {
		return {
			visualW: bw,
			visualH: bh,
			baseTextAngle: 180,
			toPdfCoords: (u, v) => ({ x: bx + bw - u, y: by + bh - v })
		};
	}

	if (angle === 270) {
		return {
			visualW: bh,
			visualH: bw,
			baseTextAngle: 270,
			toPdfCoords: (u, v) => ({ x: bx + v, y: by + bh - u })
		};
	}

	return {
		visualW: bw,
		visualH: bh,
		baseTextAngle: 0,
		toPdfCoords: (u, v) => ({ x: bx + u, y: by + v })
	};
}

function applyMetadata(outDoc: PDFDocument, metadata: PdfMetadataOptions): void {
	const title = metadata.title.trim();
	const author = metadata.author.trim();
	const subject = metadata.subject.trim();
	const keywordsRaw = metadata.keywords.trim();

	let modified = false;

	if (title) {
		outDoc.setTitle(title);
		modified = true;
	}
	if (author) {
		outDoc.setAuthor(author);
		modified = true;
	}
	if (subject) {
		outDoc.setSubject(subject);
		modified = true;
	}
	if (keywordsRaw) {
		const keywords = keywordsRaw
			.split(',')
			.map((item) => item.trim())
			.filter((item) => item.length > 0);
		if (keywords.length > 0) {
			outDoc.setKeywords(keywords);
			modified = true;
		}
	}

	if (modified) {
		outDoc.setModificationDate(new Date());
	}
}

function formatPageNumberLabel(
	displayNum: number,
	displayTotal: number,
	options: PageNumberOptions
): string {
	let label: string;
	switch (options.format) {
		case 'number':
			label = String(displayNum);
			break;
		case 'page-x-of-y':
			label = `Page ${displayNum} of ${displayTotal}`;
			break;
		case 'x-of-y':
		default:
			label = `${displayNum} / ${displayTotal}`;
			break;
	}

	const trimmedPrefix = options.prefix.trim();
	return trimmedPrefix ? `${trimmedPrefix} ${label}` : label;
}

function drawWatermarkOnPage(
	page: PDFPage,
	geom: VisualPageGeometry,
	font: PDFFont,
	text: string,
	options: WatermarkOptions,
	color: RGB
): void {
	const baseFontSize = Math.min(160, Math.max(12, options.fontSize));
	const opacity = Math.min(0.9, Math.max(0.05, options.opacity));
	const visualAngleDeg = options.angle === -45 ? -45 : 0;

	const maxAllowedWidth =
		visualAngleDeg === 0
			? geom.visualW * 0.9
			: Math.hypot(geom.visualW, geom.visualH) * 0.72;

	const measuredWidth = font.widthOfTextAtSize(text, baseFontSize);
	const effectiveSize =
		measuredWidth > maxAllowedWidth && measuredWidth > 0
			? Math.max(8, baseFontSize * (maxAllowedWidth / measuredWidth))
			: baseFontSize;

	const textW = font.widthOfTextAtSize(text, effectiveSize);
	const textH = font.heightAtSize(effectiveSize, { descender: false });

	const rad = (visualAngleDeg * Math.PI) / 180;
	const cosA = Math.cos(rad);
	const sinA = Math.sin(rad);

	const centerU = geom.visualW / 2;
	const centerV = geom.visualH / 2;

	const uStart = centerU - (textW / 2) * cosA + (textH / 2) * sinA;
	const vStart = centerV - (textW / 2) * sinA - (textH / 2) * cosA;

	const pos = geom.toPdfCoords(uStart, vStart);

	page.drawText(text, {
		x: pos.x,
		y: pos.y,
		size: effectiveSize,
		font,
		color,
		opacity,
		rotate: degrees(geom.baseTextAngle + visualAngleDeg)
	});
}

function drawPageNumberOnPage(
	page: PDFPage,
	geom: VisualPageGeometry,
	font: PDFFont,
	text: string,
	options: PageNumberOptions,
	color: RGB
): void {
	const fontSize = Math.min(36, Math.max(6, options.fontSize));
	const edgeMargin = Math.min(24, Math.max(10, Math.min(geom.visualW, geom.visualH) * 0.04));

	const textW = font.widthOfTextAtSize(text, fontSize);
	const textH = font.heightAtSize(fontSize, { descender: false });

	let uStart: number;
	if (options.position.endsWith('-left')) {
		uStart = edgeMargin;
	} else if (options.position.endsWith('-right')) {
		uStart = geom.visualW - edgeMargin - textW;
	} else {
		uStart = (geom.visualW - textW) / 2;
	}

	const maxU = Math.max(4, geom.visualW - textW - 4);
	uStart = Math.max(4, Math.min(uStart, maxU));

	const isTop = options.position.startsWith('top-');
	const vStart = isTop ? geom.visualH - edgeMargin - textH : edgeMargin;

	const pos = geom.toPdfCoords(uStart, vStart);

	page.drawText(text, {
		x: pos.x,
		y: pos.y,
		size: fontSize,
		font,
		color,
		rotate: degrees(geom.baseTextAngle)
	});
}

async function applyEnhancements(
	outDoc: PDFDocument,
	enhancements: ExportEnhancements,
	isCancelled?: () => boolean
): Promise<void> {
	applyMetadata(outDoc, enhancements.metadata);

	const outPages = outDoc.getPages();
	if (outPages.length === 0) return;

	const rawWatermarkText = enhancements.watermark.text.trim();
	const wantsWatermark = enhancements.watermark.enabled && rawWatermarkText.length > 0;
	const wantsPageNumbers = enhancements.pageNumbers.enabled;

	if (!wantsWatermark && !wantsPageNumbers) return;

	let watermarkFont: PDFFont | null = null;
	let safeWatermarkText = '';
	let watermarkColor: RGB = rgb(0.5, 0.5, 0.5);

	if (wantsWatermark) {
		watermarkFont = await outDoc.embedFont(StandardFonts.HelveticaBold);
		safeWatermarkText = sanitizeWinAnsiText(watermarkFont, rawWatermarkText);
		watermarkColor = resolveWatermarkColor(enhancements.watermark.color);
	}

	let numberFont: PDFFont | null = null;
	let numberColor: RGB = rgb(0.28, 0.33, 0.41);
	const startAt = Math.max(
		1,
		Math.floor(Number.isFinite(enhancements.pageNumbers.startAt) ? enhancements.pageNumbers.startAt : 1)
	);
	const skipFirst = enhancements.pageNumbers.skipFirst;
	const displayTotal = Math.max(
		1,
		startAt + (skipFirst ? outPages.length - 2 : outPages.length - 1)
	);

	if (wantsPageNumbers) {
		numberFont = await outDoc.embedFont(StandardFonts.Helvetica);
		numberColor = resolvePageNumberColor(enhancements.pageNumbers.color);
	}

	for (let i = 0; i < outPages.length; i++) {
		if (i > 0 && i % 10 === 0) {
			await yieldToEventLoop();
			assertNotCancelled(isCancelled);
		}

		const page = outPages[i];
		const geom = getVisualPageGeometry(page);

		if (watermarkFont && safeWatermarkText.length > 0) {
			drawWatermarkOnPage(
				page,
				geom,
				watermarkFont,
				safeWatermarkText,
				enhancements.watermark,
				watermarkColor
			);
		}

		if (numberFont && !(skipFirst && i === 0)) {
			const displayNum = startAt + (skipFirst ? i - 1 : i);
			const rawLabel = formatPageNumberLabel(displayNum, displayTotal, enhancements.pageNumbers);
			const safeLabel = sanitizeWinAnsiText(numberFont, rawLabel);
			drawPageNumberOnPage(page, geom, numberFont, safeLabel, enhancements.pageNumbers, numberColor);
		}
	}
}

/**
 * Builds a single PDF from an ordered mix of PDF pages, images, and blank pages.
 * Batches unique PDF page indices per source file to avoid duplicating shared fonts/assets,
 * then assembles pages in exact requested order and applies optional enhancements.
 */
async function buildPdfBytes(
	pages: WorkerPageSpec[],
	imageLayout: ImageLayoutOptions = DEFAULT_IMAGE_LAYOUT,
	enhancements: ExportEnhancements = DEFAULT_EXPORT_ENHANCEMENTS,
	imageOverrideMap?: Map<string, ImageOverrideSpec>,
	onPageDone?: (current: number, total: number) => void,
	isCancelled?: () => boolean
): Promise<Uint8Array> {
	if (pages.length === 0) {
		throw new Error('Cannot export an empty PDF. Keep or select at least one page.');
	}

	assertNotCancelled(isCancelled);

	const outDoc = await PDFDocument.create();
	const copiedPdfPages = new Array<PDFPage | null>(pages.length).fill(null);

	let remainingPdfSlots: IndexedPageSlot[] = [];
	for (let outPos = 0; outPos < pages.length; outPos++) {
		const spec = pages[outPos];
		if (spec.kind === 'pdf') {
			remainingPdfSlots.push({ ...spec, outPos });
		}
	}

	let completedCount = 0;

	// Pass 1: copy all PDF pages in grouped batches per source document
	while (remainingPdfSlots.length > 0) {
		assertNotCancelled(isCancelled);

		const nextRemaining: IndexedPageSlot[] = [];
		const batchBySource = new Map<string, IndexedPageSlot[]>();
		const seenInPass = new Set<string>();

		for (const slot of remainingPdfSlots) {
			const dedupeKey = `${slot.sourceId}:${slot.sourcePageIndex}`;
			if (seenInPass.has(dedupeKey)) {
				nextRemaining.push(slot);
				continue;
			}
			seenInPass.add(dedupeKey);

			const group = batchBySource.get(slot.sourceId);
			if (group) {
				group.push(slot);
			} else {
				batchBySource.set(slot.sourceId, [slot]);
			}
		}

		for (const [sourceId, sourceSlots] of batchBySource) {
			assertNotCancelled(isCancelled);

			const stored = sourceDocs.get(sourceId);
			if (!stored) {
				throw new Error(
					'One of the source PDFs is no longer available in memory. Please re-add it.'
				);
			}

			const pageCount = stored.doc.getPageCount();
			const indices = sourceSlots.map((slot) => {
				if (slot.sourcePageIndex < 0 || slot.sourcePageIndex >= pageCount) {
					throw new Error(
						`Invalid page index (${slot.sourcePageIndex + 1}) for "${stored.name}".`
					);
				}
				return slot.sourcePageIndex;
			});

			const copiedPages = await outDoc.copyPages(stored.doc, indices);

			for (let i = 0; i < sourceSlots.length; i++) {
				const slot = sourceSlots[i];
				const copiedPage = copiedPages[i];

				const delta = normalizeRotation(slot.rotationDelta);
				if (delta !== 0) {
					const currentAngle = copiedPage.getRotation().angle;
					const nextAngle = normalizeRotation(currentAngle + delta);
					copiedPage.setRotation(degrees(nextAngle));
				}

				copiedPdfPages[slot.outPos] = copiedPage;
				completedCount++;
				onPageDone?.(completedCount, pages.length);
			}

			await yieldToEventLoop();
		}

		remainingPdfSlots = nextRemaining;
	}

	// Pass 2: assemble PDF pages, insert blank pages, and draw image pages in exact workspace order
	const embeddedImageCache = new Map<string, PDFImage>();

	for (let outPos = 0; outPos < pages.length; outPos++) {
		if (outPos > 0 && outPos % 4 === 0) {
			await yieldToEventLoop();
		}
		assertNotCancelled(isCancelled);

		const spec = pages[outPos];

		if (spec.kind === 'pdf') {
			const copiedPage = copiedPdfPages[outPos];
			if (!copiedPage) {
				throw new Error('Failed to assemble a copied PDF page.');
			}
			outDoc.addPage(copiedPage);
			continue;
		}

		if (spec.kind === 'blank') {
			const blankW =
				typeof spec.blankWidth === 'number' &&
				Number.isFinite(spec.blankWidth) &&
				spec.blankWidth > 0
					? spec.blankWidth
					: PAPER_SIZES_PT.a4.width;
			const blankH =
				typeof spec.blankHeight === 'number' &&
				Number.isFinite(spec.blankHeight) &&
				spec.blankHeight > 0
					? spec.blankHeight
					: PAPER_SIZES_PT.a4.height;

			const blankPage = outDoc.addPage([blankW, blankH]);
			blankPage.drawRectangle({
				x: 0,
				y: 0,
				width: blankW,
				height: blankH,
				color: rgb(1, 1, 1)
			});

			const delta = normalizeRotation(spec.rotationDelta);
			if (delta !== 0) {
				blankPage.setRotation(degrees(delta));
			}

			completedCount++;
			onPageDone?.(completedCount, pages.length);
			continue;
		}

		const stored = sourceImages.get(spec.sourceId);
		if (!stored) {
			throw new Error(
				'One of the source images is no longer available in memory. Please re-add it.'
			);
		}

		const override = imageOverrideMap?.get(spec.sourceId);
		const useCompact =
			!override && imageLayout.quality !== 'original' && stored.compactBuffer !== null;
		const cacheKey = `${spec.sourceId}:${override ? 'override' : useCompact ? 'compact' : 'original'}`;

		let embedded = embeddedImageCache.get(cacheKey);
		if (!embedded) {
			const activeBuffer = override
				? override.buffer
				: useCompact && stored.compactBuffer
					? stored.compactBuffer
					: stored.originalBuffer;
			const activeMime: SupportedImageMime = override
				? override.mimeType
				: useCompact
					? 'image/jpeg'
					: stored.mimeType;

			embedded =
				activeMime === 'image/jpeg'
					? await outDoc.embedJpg(activeBuffer)
					: await outDoc.embedPng(activeBuffer);
			embeddedImageCache.set(cacheKey, embedded);
		}

		const { pageWidth, pageHeight, marginPt } = getPaperDimensions(
			stored.width,
			stored.height,
			imageLayout
		);

		const boxW = Math.max(1, pageWidth - marginPt * 2);
		const boxH = Math.max(1, pageHeight - marginPt * 2);
		const boxX = marginPt;
		const boxY = marginPt;

		const scaleX = boxW / embedded.width;
		const scaleY = boxH / embedded.height;
		const drawScale =
			imageLayout.fitMode === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

		const drawW = embedded.width * drawScale;
		const drawH = embedded.height * drawScale;
		const drawX = boxX + (boxW - drawW) / 2;
		const drawY = boxY + (boxH - drawH) / 2;

		const imgPage = outDoc.addPage([pageWidth, pageHeight]);
		imgPage.drawRectangle({
			x: 0,
			y: 0,
			width: pageWidth,
			height: pageHeight,
			color: rgb(1, 1, 1)
		});

		if (imageLayout.fitMode === 'cover' && imageLayout.pageSize !== 'fit') {
			imgPage.pushOperators(
				pushGraphicsState(),
				rectangle(boxX, boxY, boxW, boxH),
				clip(),
				endPath()
			);
			imgPage.drawImage(embedded, { x: drawX, y: drawY, width: drawW, height: drawH });
			imgPage.pushOperators(popGraphicsState());
		} else {
			imgPage.drawImage(embedded, { x: drawX, y: drawY, width: drawW, height: drawH });
		}

		const delta = normalizeRotation(spec.rotationDelta);
		if (delta !== 0) {
			imgPage.setRotation(degrees(delta));
		}

		completedCount++;
		onPageDone?.(completedCount, pages.length);
	}

	// Pass 3: apply metadata, watermark, and page numbers
	assertNotCancelled(isCancelled);
	await applyEnhancements(outDoc, enhancements, isCancelled);
	assertNotCancelled(isCancelled);

	return outDoc.save();
}

function buildImageOverrideMap(overrides?: ImageOverrideSpec[]): Map<string, ImageOverrideSpec> | undefined {
	if (!overrides || overrides.length === 0) return undefined;
	const map = new Map<string, ImageOverrideSpec>();
	for (const item of overrides) {
		map.set(item.sourceId, item);
	}
	return map;
}

async function handleRequest(
	request: PdfWorkerRequest,
	isCancelled?: () => boolean
): Promise<void> {
	switch (request.type) {
		case 'register-source': {
			try {
				const doc = await PDFDocument.load(request.buffer, {
					updateMetadata: false
				});

				if (doc.isEncrypted) {
					postError(
						request.requestId,
						'Encrypted or password-protected PDFs are not supported yet.',
						request.sourceId
					);
					return;
				}

				sourceDocs.set(request.sourceId, { name: request.name, doc });
				ctx.postMessage({
					type: 'source-registered',
					requestId: request.requestId,
					sourceId: request.sourceId,
					pageCount: doc.getPageCount()
				});
			} catch (err) {
				postError(request.requestId, formatErrorMessage(err), request.sourceId);
			}
			return;
		}

		case 'register-image': {
			sourceImages.set(request.sourceId, {
				name: request.name,
				mimeType: request.mimeType,
				width: request.width,
				height: request.height,
				originalBuffer: request.originalBuffer,
				compactBuffer: request.compactBuffer
			});
			ctx.postMessage({
				type: 'source-registered',
				requestId: request.requestId,
				sourceId: request.sourceId,
				pageCount: 1
			});
			return;
		}

		case 'remove-source': {
			sourceDocs.delete(request.sourceId);
			sourceImages.delete(request.sourceId);
			ctx.postMessage({
				type: 'source-removed',
				requestId: request.requestId,
				sourceId: request.sourceId
			});
			return;
		}

		case 'reset': {
			sourceDocs.clear();
			sourceImages.clear();
			ctx.postMessage({
				type: 'reset-done',
				requestId: request.requestId
			});
			return;
		}

		case 'cancel-export': {
			return;
		}

		case 'build-pdf': {
			try {
				const totalPages = request.pages.length;
				const overrideMap = buildImageOverrideMap(request.imageOverrides);

				const bytes = await buildPdfBytes(
					request.pages,
					request.imageLayout,
					request.enhancements,
					overrideMap,
					(current, total) => {
						if (current === total || current % 5 === 0) {
							ctx.postMessage({
								type: 'progress',
								requestId: request.requestId,
								current,
								total,
								label: `Building PDF (${current}/${total} pages)...`
							});
						}
					},
					isCancelled
				);

				assertNotCancelled(isCancelled);

				const outBuffer = bytes.slice().buffer;
				ctx.postMessage(
					{
						type: 'export-ready',
						requestId: request.requestId,
						filename: request.outputName.toLowerCase().endsWith('.pdf')
							? request.outputName
							: `${request.outputName}.pdf`,
						mimeType: 'application/pdf',
						buffer: outBuffer,
						pageCount: totalPages,
						fileCount: 1
					},
					[outBuffer]
				);
			} catch (err) {
				if (err instanceof ExportCancelledError) {
					ctx.postMessage({
						type: 'export-cancelled',
						requestId: request.requestId
					});
					return;
				}
				throw err;
			}
			return;
		}

		case 'split-zip': {
			try {
				if (request.groups.length === 0) {
					throw new Error('No output groups were provided for splitting.');
				}

				const overrideMap = buildImageOverrideMap(request.imageOverrides);
				const zipEntries: Record<string, Uint8Array> = {};
				const usedNames = new Set<string>();
				let totalPages = 0;

				for (let i = 0; i < request.groups.length; i++) {
					await yieldToEventLoop();
					assertNotCancelled(isCancelled);

					const group = request.groups[i];
					ctx.postMessage({
						type: 'progress',
						requestId: request.requestId,
						current: i + 1,
						total: request.groups.length,
						label: `Creating PDF ${i + 1} of ${request.groups.length}...`
					});

					const pdfBytes = await buildPdfBytes(
						group.pages,
						request.imageLayout,
						request.enhancements,
						overrideMap,
						undefined,
						isCancelled
					);
					const filename = ensureUniquePdfFilename(group.filename, usedNames);
					zipEntries[filename] = pdfBytes;
					totalPages += group.pages.length;
				}

				assertNotCancelled(isCancelled);

				ctx.postMessage({
					type: 'progress',
					requestId: request.requestId,
					current: request.groups.length,
					total: request.groups.length,
					label: 'Packaging ZIP archive...'
				});

				const zipped = zipSync(zipEntries, { level: 0 });
				const outBuffer = zipped.slice().buffer;

				ctx.postMessage(
					{
						type: 'export-ready',
						requestId: request.requestId,
						filename: request.zipName.toLowerCase().endsWith('.zip')
							? request.zipName
							: `${request.zipName}.zip`,
						mimeType: 'application/zip',
						buffer: outBuffer,
						pageCount: totalPages,
						fileCount: request.groups.length
					},
					[outBuffer]
				);
			} catch (err) {
				if (err instanceof ExportCancelledError) {
					ctx.postMessage({
						type: 'export-cancelled',
						requestId: request.requestId
					});
					return;
				}
				throw err;
			}
			return;
		}
	}
}

ctx.onmessage = (event: MessageEvent<PdfWorkerRequest>) => {
	const request = event.data;

	if (request.type === 'cancel-export') {
		cancelRequestedSeq = nextExportSeq;
		return;
	}

	const isExport = request.type === 'build-pdf' || request.type === 'split-zip';
	const exportSeq = isExport ? ++nextExportSeq : 0;
	const isCancelled = isExport ? () => exportSeq <= cancelRequestedSeq : undefined;

	taskQueue = taskQueue
		.then(() => handleRequest(request, isCancelled))
		.catch((err: unknown) => {
			postError(request.requestId, formatErrorMessage(err));
		});
};
