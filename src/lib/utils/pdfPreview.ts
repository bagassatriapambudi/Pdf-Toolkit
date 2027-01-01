/**
 * Client-side PDF thumbnail and high-resolution preview renderer powered by pdfjs-dist.
 * Uses the self-hosted worker bundled in static/pdf.worker.min.mjs (no external CDN).
 */

import * as pdfjsLib from 'pdfjs-dist';
import { resolve } from '$app/paths';
import { normalizeRotation } from './format';

let isWorkerConfigured = false;

function ensurePdfWorkerConfigured() {
	if (isWorkerConfigured) return;
	const basePath = resolve('/');
	const prefix = basePath.endsWith('/') ? basePath : `${basePath}/`;
	pdfjsLib.GlobalWorkerOptions.workerSrc = `${prefix}pdf.worker.min.mjs`;
	isWorkerConfigured = true;
}

export interface RenderedPagePreview {
	pageIndex: number;
	width: number;
	height: number;
	originalRotation: number;
	thumbnailUrl: string;
}

export interface RenderThumbnailsOptions {
	/** Maximum rendered dimension (width or height) in pixels. Defaults to 280. */
	maxDimension?: number;
	/** Called immediately once the PDF metadata is loaded. */
	onMeta?: (pageCount: number) => void;
	/** Called after each page thumbnail finishes rendering. */
	onPage?: (preview: RenderedPagePreview) => void;
	/** Called if a single page fails to render so remaining pages can continue. */
	onPageError?: (pageIndex: number, error: string) => void;
	/** Optional AbortSignal to stop rendering when the user clears or removes the file. */
	signal?: AbortSignal;
}

function canvasToBlob(
	canvas: HTMLCanvasElement,
	preferredType: string,
	quality: number
): Promise<Blob> {
	return new Promise((resolveBlob, reject) => {
		canvas.toBlob(
			(blob) => {
				if (blob) {
					resolveBlob(blob);
					return;
				}
				if (preferredType !== 'image/jpeg') {
					canvas.toBlob(
						(fallbackBlob) => {
							if (fallbackBlob) resolveBlob(fallbackBlob);
							else reject(new Error('Failed to encode preview image.'));
						},
						'image/jpeg',
						quality
					);
					return;
				}
				reject(new Error('Failed to encode preview image.'));
			},
			preferredType,
			quality
		);
	});
}

function handlePdfLoadError(err: unknown): never {
	if (err instanceof Error && err.name === 'PasswordException') {
		throw new Error('This PDF is password-protected and cannot be opened locally.');
	}
	throw new Error(err instanceof Error ? err.message : 'Failed to parse PDF document.');
}

async function renderPageToUrl(
	pdfDoc: pdfjsLib.PDFDocumentProxy,
	pageNumber: number,
	maxDimension: number,
	quality: number,
	minScale = 0.15,
	maxScale = 1.5
): Promise<RenderedPagePreview> {
	let canvas: HTMLCanvasElement | null = null;
	try {
		const page = await pdfDoc.getPage(pageNumber);
		const baseViewport = page.getViewport({ scale: 1 });
		const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
		const scale = Math.min(Math.max(maxDimension / maxSide, minScale), maxScale);
		const viewport = page.getViewport({ scale });

		canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(viewport.width));
		canvas.height = Math.max(1, Math.round(viewport.height));

		const context = canvas.getContext('2d', { alpha: false });
		if (!context) {
			throw new Error('Unable to acquire 2D canvas context.');
		}

		// Fill with white so transparent PDFs preview cleanly like printed paper
		context.fillStyle = '#ffffff';
		context.fillRect(0, 0, canvas.width, canvas.height);

		await page.render({
			canvas,
			viewport
		}).promise;

		const blob = await canvasToBlob(canvas, 'image/webp', quality);
		const thumbnailUrl = URL.createObjectURL(blob);
		const originalRotation = normalizeRotation(page.rotate);
		page.cleanup();

		return {
			pageIndex: pageNumber - 1,
			width: baseViewport.width,
			height: baseViewport.height,
			originalRotation,
			thumbnailUrl
		};
	} finally {
		if (canvas) {
			canvas.width = 0;
			canvas.height = 0;
		}
	}
}

/**
 * Inspects a PDF ArrayBuffer and progressively renders lightweight thumbnails for every page.
 * The caller keeps ownership of the input buffer because a copy is transferred to PDF.js.
 */
export async function renderPdfThumbnails(
	buffer: ArrayBuffer,
	options: RenderThumbnailsOptions = {}
): Promise<{ pageCount: number; aborted: boolean }> {
	ensurePdfWorkerConfigured();
	const { maxDimension = 280, onMeta, onPage, onPageError, signal } = options;

	const pdfData = new Uint8Array(buffer.slice(0));
	const loadingTask = pdfjsLib.getDocument({ data: pdfData });
	const pdfDoc = await loadingTask.promise.catch(handlePdfLoadError);
	const pageCount = pdfDoc.numPages;

	try {
		if (signal?.aborted) {
			return { pageCount, aborted: true };
		}

		onMeta?.(pageCount);

		for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
			if (signal?.aborted) {
				return { pageCount, aborted: true };
			}

			const pageIndex = pageNumber - 1;
			try {
				const preview = await renderPageToUrl(pdfDoc, pageNumber, maxDimension, 0.8);
				if (signal?.aborted) {
					URL.revokeObjectURL(preview.thumbnailUrl);
					return { pageCount, aborted: true };
				}
				onPage?.(preview);
			} catch (err) {
				onPageError?.(
					pageIndex,
					err instanceof Error ? err.message : 'Could not render page preview.'
				);
			}
		}

		return { pageCount, aborted: false };
	} finally {
		try {
			await loadingTask.destroy();
		} catch {
			// Ignore cleanup errors during teardown
		}
	}
}

/**
 * Renders a single PDF page at higher resolution on demand for the preview modal.
 * Reads directly from a File or ArrayBuffer without holding decoded bitmaps permanently in RAM.
 */
export async function renderSinglePdfPagePreview(
	source: File | ArrayBuffer,
	pageIndex: number,
	maxDimension = 1400,
	signal?: AbortSignal
): Promise<RenderedPagePreview | null> {
	ensurePdfWorkerConfigured();
	const rawBuffer = source instanceof File ? await source.arrayBuffer() : source;
	if (signal?.aborted) return null;

	const pdfData = new Uint8Array(rawBuffer.slice(0));
	const loadingTask = pdfjsLib.getDocument({ data: pdfData });
	const pdfDoc = await loadingTask.promise.catch(handlePdfLoadError);

	try {
		if (signal?.aborted) return null;
		const pageNumber = pageIndex + 1;
		if (pageNumber < 1 || pageNumber > pdfDoc.numPages) {
			throw new Error(`Page ${pageNumber} is out of range.`);
		}

		const preview = await renderPageToUrl(pdfDoc, pageNumber, maxDimension, 0.88, 0.2, 3.0);
		if (signal?.aborted) {
			URL.revokeObjectURL(preview.thumbnailUrl);
			return null;
		}
		return preview;
	} finally {
		try {
			await loadingTask.destroy();
		} catch {
			// Ignore cleanup errors during teardown
		}
	}
}
