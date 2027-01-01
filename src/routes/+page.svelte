<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { beforeNavigate, goto } from '$app/navigation';
	import PageGrid from '../lib/components/PageGrid.svelte';
	import SourceFilesBar from '../lib/components/SourceFilesBar.svelte';
	import ExportSidebar from '../lib/components/ExportSidebar.svelte';
	import PagePreviewModal from '../lib/components/PagePreviewModal.svelte';
	import LeaveConfirmModal from '../lib/components/LeaveConfirmModal.svelte';
	import InsertBlankModal from '../lib/components/InsertBlankModal.svelte';
	import { renderPdfThumbnails } from '../lib/utils/pdfPreview';
	import { encodeImageVariant, isImageFile, prepareImageForPdf } from '../lib/utils/imagePrep';
	import {
		getEffectiveDimensions,
		normalizePath,
		normalizeRotation,
		sanitizeFilename,
		stripSupportedExt
	} from '../lib/utils/format';
	import {
		buildDefaultRangeString,
		formatSplitEntryFilename,
		parseCustomRanges
	} from '../lib/utils/ranges';
	import {
		BLANK_SOURCE_ID,
		DEFAULT_EXPORT_ENHANCEMENTS,
		DEFAULT_IMAGE_LAYOUT,
		DEFAULT_PDF_METADATA,
		DEFAULT_PAGE_NUMBERS,
		DEFAULT_WATERMARK,
		PAPER_SIZES_PT,
		type ExportEnhancements,
		type ExportTab,
		type GridDensity,
		type ImageLayoutOptions,
		type ImageOverrideSpec,
		type ImageSizeStats,
		type InsertBlankConfig,
		type PageNumberOptions,
		type PdfMetadataOptions,
		type PdfPageItem,
		type PdfWorkerResponse,
		type SourcePdfMeta,
		type SplitGroupSpec,
		type SplitMode,
		type WatermarkOptions,
		type WorkerPageSpec
	} from '../lib/types/pdf';

	const MAX_HISTORY = 25;

	let worker: Worker | null = null;

	// Non-reactive maps used solely for imperative tracking (AbortControllers, File handles, Object URLs)
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const previewControllers = new Map<string, AbortController>();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const sourceFiles = new Map<string, File>();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const sourceThumbUrls = new Map<string, Set<string>>();

	let dragDepth = 0;
	let nextColorIndex = 0;
	let lastClickedIndex = -1;
	let bypassLeaveGuard = false;
	let activeExportRequestId: string | null = null;
	let exportPrepToken = 0;

	let sources = $state<SourcePdfMeta[]>([]);
	let registeredSourceIds = $state<string[]>([]);
	let pendingIngestIds = $state<string[]>([]);
	let pages = $state<PdfPageItem[]>([]);
	let undoStack = $state<PdfPageItem[][]>([]);
	let redoStack = $state<PdfPageItem[][]>([]);

	let isDraggingFiles = $state(false);
	let isExporting = $state(false);
	let isCancelling = $state(false);
	let exportProgress = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);

	let exportTab = $state<ExportTab>('merge');
	let showSourceList = $state(true);
	let imageSettingsOpen = $state(false);
	let enhancePanelOpen = $state(false);
	let gridDensity = $state<GridDensity>('normal');

	let outputName = $state('');
	let splitMode = $state<SplitMode>('single');
	let pagesPerSplit = $state(2);
	let customRanges = $state('');
	let rangeDirty = $state(false);

	let imageLayout = $state<ImageLayoutOptions>({ ...DEFAULT_IMAGE_LAYOUT });
	let enhancements = $state<ExportEnhancements>({
		pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
		watermark: { ...DEFAULT_WATERMARK },
		metadata: { ...DEFAULT_PDF_METADATA }
	});

	// Modal states
	let showLeaveModal = $state(false);
	let pendingTarget = $state<URL | null>(null);
	let showInsertBlankModal = $state(false);
	let previewPageId = $state<string | null>(null);

	let fileInputEl: HTMLInputElement | undefined = $state();
	let exportPanelEl: HTMLElement | undefined = $state();

	const densityOptions: { value: GridDensity; label: string }[] = [
		{ value: 'compact', label: 'S' },
		{ value: 'normal', label: 'M' },
		{ value: 'large', label: 'L' }
	];

	let selectedPages = $derived(pages.filter((p) => p.selected));
	let allSelected = $derived(pages.length > 0 && selectedPages.length === pages.length);
	let blankPageCount = $derived(pages.filter((p) => p.kind === 'blank').length);

	let allSourcesReady = $derived(
		sources.every((s) => registeredSourceIds.includes(s.id)) &&
			(sources.length > 0 || pages.length > 0)
	);
	let hasWorkspaceData = $derived(sources.length > 0 || pages.length > 0);
	let isReadingPages = $derived(pendingIngestIds.length > 0);

	let imageSources = $derived(sources.filter((s) => s.kind === 'image'));
	let hasImageSources = $derived(imageSources.length > 0);
	let hasPdfSources = $derived(sources.some((s) => s.kind === 'pdf'));

	let canUndo = $derived(undoStack.length > 0 && !isExporting);
	let canRedo = $derived(redoStack.length > 0 && !isExporting);

	let imageSizeStats = $derived.by<ImageSizeStats>(() => {
		let originalTotal = 0;
		let compactTotal = 0;
		let readyCount = 0;

		for (const src of imageSources) {
			if (src.compactSize !== undefined) {
				originalTotal += src.size;
				compactTotal += src.compactSize;
				readyCount++;
			}
		}

		const savedBytes = Math.max(0, originalTotal - compactTotal);
		const savedPercent = originalTotal > 0 ? Math.round((savedBytes / originalTotal) * 100) : 0;

		return { originalTotal, compactTotal, savedBytes, savedPercent, readyCount };
	});

	let defaultOutputName = $derived.by(() => {
		if (sources.length === 0) {
			return pages.length > 0 ? 'blank-pages.pdf' : 'merged.pdf';
		}
		if (sources.length === 1) {
			const base = stripSupportedExt(sources[0].name);
			return sources[0].kind === 'image' ? `${base}.pdf` : `${base}-organized.pdf`;
		}
		if (!hasPdfSources) return `images-${pages.length}-pages.pdf`;
		return `merged-${sources.length}-files.pdf`;
	});

	let defaultOutputBaseName = $derived(
		sanitizeFilename(stripSupportedExt(defaultOutputName), 'merged')
	);

	let splitBaseName = $derived(
		sanitizeFilename(
			stripSupportedExt(outputName.trim() || (sources.length === 1 ? sources[0].name : 'pdf')),
			'pdf'
		)
	);

	let splitZipPreviewName = $derived(`${splitBaseName}-split.zip`);

	let fixedSplitCount = $derived(
		pages.length === 0 ? 0 : Math.ceil(pages.length / Math.max(1, Math.floor(pagesPerSplit || 1)))
	);

	let rangePreview = $derived.by(() => {
		if (splitMode !== 'ranges' || pages.length === 0) {
			return { groups: [] as number[][], error: null as string | null };
		}
		return parseCustomRanges(customRanges, pages.length);
	});

	let mergeDisabledReason = $derived.by(() => {
		if (isExporting) return null;
		if (sources.length > 0 && !allSourcesReady) return 'Preparing files in browser...';
		if (pages.length === 0) return 'Add at least one page to export.';
		return null;
	});

	let splitDisabledReason = $derived.by(() => {
		if (isExporting) return null;
		if (sources.length > 0 && !allSourcesReady) return 'Preparing files in browser...';
		if (pages.length === 0) return 'Add at least one page to split.';
		if (splitMode === 'ranges' && rangePreview.error) {
			return 'Enter valid page ranges above.';
		}
		return null;
	});

	let previewPageIndex = $derived(
		previewPageId ? pages.findIndex((p) => p.id === previewPageId) : -1
	);
	let previewPageItem = $derived(previewPageIndex >= 0 ? pages[previewPageIndex] : null);
	let previewSourceFile = $derived(
		previewPageItem && previewPageItem.kind !== 'blank'
			? (sourceFiles.get(previewPageItem.sourceId) ?? null)
			: null
	);

	let referenceDimensions = $derived.by(() => {
		const target =
			selectedPages.length > 0
				? selectedPages[selectedPages.length - 1]
				: pages.length > 0
					? pages[pages.length - 1]
					: null;
		if (!target) return null;

		const eff = getEffectiveDimensions(target);
		if (target.kind === 'image') {
			const maxSide = Math.max(eff.width, eff.height, 1);
			const scale = maxSide > PAPER_SIZES_PT.a4.height ? PAPER_SIZES_PT.a4.height / maxSide : 1;
			return {
				width: Math.max(1, eff.width * scale),
				height: Math.max(1, eff.height * scale)
			};
		}
		return eff;
	});

	onMount(() => {
		worker = new Worker(new URL('../lib/workers/pdf.worker.ts', import.meta.url), {
			type: 'module'
		});

		worker.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
			const msg = event.data;
			switch (msg.type) {
				case 'source-registered': {
					if (!registeredSourceIds.includes(msg.sourceId)) {
						registeredSourceIds = [...registeredSourceIds, msg.sourceId];
					}
					break;
				}
				case 'source-removed':
				case 'reset-done': {
					break;
				}
				case 'progress': {
					if (activeExportRequestId && msg.requestId !== activeExportRequestId) return;
					exportProgress = msg.label;
					break;
				}
				case 'export-cancelled': {
					if (activeExportRequestId && msg.requestId !== activeExportRequestId) return;
					activeExportRequestId = null;
					isExporting = false;
					isCancelling = false;
					exportProgress = null;
					statusMessage = 'Export cancelled. Your workspace files are still loaded.';
					break;
				}
				case 'export-ready': {
					if (activeExportRequestId && msg.requestId !== activeExportRequestId) return;
					activeExportRequestId = null;
					isExporting = false;
					isCancelling = false;
					exportProgress = null;
					downloadArrayBuffer(msg.buffer, msg.filename, msg.mimeType);
					statusMessage =
						msg.mimeType === 'application/zip'
							? `Exported ${msg.fileCount} PDF files (${msg.pageCount} pages) as ${msg.filename}.`
							: `Exported ${msg.pageCount} page(s) as ${msg.filename}.`;
					break;
				}
				case 'error': {
					if (msg.sourceId) {
						cleanupSource(msg.sourceId, false);
					}
					if (!msg.sourceId || msg.requestId === activeExportRequestId) {
						activeExportRequestId = null;
						isExporting = false;
						isCancelling = false;
						exportProgress = null;
					}
					errorMessage = msg.error;
					break;
				}
			}
		};

		worker.onerror = (event: ErrorEvent) => {
			activeExportRequestId = null;
			isExporting = false;
			isCancelling = false;
			exportProgress = null;
			errorMessage =
				event.message || 'The local PDF worker encountered an unexpected error. Please retry.';
		};

		worker.onmessageerror = () => {
			activeExportRequestId = null;
			isExporting = false;
			isCancelling = false;
			exportProgress = null;
			errorMessage = 'Failed to read response data from the local PDF worker.';
		};
	});

	onDestroy(() => {
		exportPrepToken++;
		worker?.terminate();
		for (const controller of previewControllers.values()) {
			controller.abort();
		}
		previewControllers.clear();
		sourceFiles.clear();
		revokeAllTrackedThumbnails();
	});

	// Guard against accidental page reload or route navigation when workspace has content
	beforeNavigate(({ to, willUnload, cancel }) => {
		if (bypassLeaveGuard || !hasWorkspaceData) return;

		if (willUnload) {
			cancel();
			return;
		}

		if (to && normalizePath(to.url.pathname) !== normalizePath(page.url.pathname)) {
			cancel();
			pendingTarget = to.url;
			showLeaveModal = true;
		}
	});

	function cancelLeave() {
		showLeaveModal = false;
		pendingTarget = null;
	}

	async function confirmLeave() {
		const target = pendingTarget;
		showLeaveModal = false;
		pendingTarget = null;
		if (!target) return;

		bypassLeaveGuard = true;
		try {
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(target);
		} finally {
			bypassLeaveGuard = false;
		}
	}

	function handleGlobalKeydown(e: KeyboardEvent) {
		if (showLeaveModal || showInsertBlankModal || previewPageId !== null) return;
		if (pages.length === 0 && undoStack.length === 0 && redoStack.length === 0) return;

		const target = e.target as HTMLElement | null;
		const tagName = target?.tagName ?? '';
		if (
			tagName === 'INPUT' ||
			tagName === 'TEXTAREA' ||
			tagName === 'SELECT' ||
			target?.isContentEditable
		) {
			return;
		}

		const hasMod = e.ctrlKey || e.metaKey;
		const key = e.key.toLowerCase();

		if (hasMod && key === 'z') {
			e.preventDefault();
			if (e.shiftKey) {
				redo();
			} else {
				undo();
			}
			return;
		}

		if (hasMod && key === 'y') {
			e.preventDefault();
			redo();
			return;
		}

		if (hasMod && key === 'a') {
			if (pages.length === 0) return;
			e.preventDefault();
			toggleSelectAll();
			return;
		}

		if (e.key === 'Escape' && selectedPages.length > 0) {
			e.preventDefault();
			pages = pages.map((p) => (p.selected ? { ...p, selected: false } : p));
			lastClickedIndex = -1;
			return;
		}

		if (isExporting) return;

		if ((e.key === 'Delete' || e.key === 'Backspace') && selectedPages.length > 0) {
			e.preventDefault();
			removeSelectedPages();
			return;
		}

		if (!hasMod && !e.altKey && key === 'r' && pages.length > 0) {
			e.preventDefault();
			rotateTargetPages(e.shiftKey ? -90 : 90);
			return;
		}

		if (!hasMod && !e.altKey && key === 'd' && selectedPages.length > 0) {
			e.preventDefault();
			duplicateSelectedPages();
		}
	}

	function trackThumbUrl(sourceId: string, url: string) {
		let bucket = sourceThumbUrls.get(sourceId);
		if (!bucket) {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			bucket = new Set<string>();
			sourceThumbUrls.set(sourceId, bucket);
		}
		bucket.add(url);
	}

	function revokeSourceThumbnails(sourceId: string) {
		const bucket = sourceThumbUrls.get(sourceId);
		if (!bucket) return;
		for (const url of bucket) {
			URL.revokeObjectURL(url);
		}
		sourceThumbUrls.delete(sourceId);
	}

	function revokeAllTrackedThumbnails() {
		for (const bucket of sourceThumbUrls.values()) {
			for (const url of bucket) {
				URL.revokeObjectURL(url);
			}
		}
		sourceThumbUrls.clear();
	}

	function clonePagesSnapshot(items: PdfPageItem[]): PdfPageItem[] {
		return items.map((item) => ({ ...item }));
	}

	function pushHistory() {
		const snapshot = clonePagesSnapshot(pages);
		const nextUndo = [...undoStack, snapshot];
		undoStack = nextUndo.length > MAX_HISTORY ? nextUndo.slice(-MAX_HISTORY) : nextUndo;
		redoStack = [];
	}

	function clearHistory() {
		undoStack = [];
		redoStack = [];
	}

	function scrubSourceFromHistory(sourceId: string) {
		undoStack = undoStack
			.map((snap) => snap.filter((p) => p.sourceId !== sourceId))
			.filter((snap) => snap.length > 0);
		redoStack = redoStack
			.map((snap) => snap.filter((p) => p.sourceId !== sourceId))
			.filter((snap) => snap.length > 0);
	}

	function syncDefaultRanges() {
		if (!rangeDirty) {
			customRanges = buildDefaultRangeString(pages.length);
		}
	}

	function undo() {
		if (!canUndo) return;
		const previous = undoStack[undoStack.length - 1];
		undoStack = undoStack.slice(0, -1);
		redoStack = [...redoStack, clonePagesSnapshot(pages)];
		pages = clonePagesSnapshot(previous);
		lastClickedIndex = -1;
		if (previewPageId && !pages.some((p) => p.id === previewPageId)) {
			previewPageId = null;
		}
		syncDefaultRanges();
	}

	function redo() {
		if (!canRedo) return;
		const next = redoStack[redoStack.length - 1];
		redoStack = redoStack.slice(0, -1);
		undoStack = [...undoStack, clonePagesSnapshot(pages)];
		pages = clonePagesSnapshot(next);
		lastClickedIndex = -1;
		if (previewPageId && !pages.some((p) => p.id === previewPageId)) {
			previewPageId = null;
		}
		syncDefaultRanges();
	}

	function scrollToExport() {
		exportPanelEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function downloadArrayBuffer(buffer: ArrayBuffer, filename: string, mimeType: string) {
		const blob = new Blob([buffer], { type: mimeType });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	function toWorkerSpec(item: PdfPageItem): WorkerPageSpec {
		if (item.kind === 'blank') {
			return {
				kind: 'blank',
				sourceId: BLANK_SOURCE_ID,
				sourcePageIndex: 0,
				rotationDelta: item.rotationDelta,
				blankWidth: item.width,
				blankHeight: item.height
			};
		}
		return {
			kind: item.kind,
			sourceId: item.sourceId,
			sourcePageIndex: item.sourcePageIndex,
			rotationDelta: item.rotationDelta
		};
	}

	function isPdfFile(file: File): boolean {
		return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
	}

	// Only activate file drop overlay when dragging OS files (ignore PageGrid internal drags)
	function onWorkspaceDragEnter(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragDepth++;
		if (!isExporting) isDraggingFiles = true;
	}

	function onWorkspaceDragOver(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
	}

	function onWorkspaceDragLeave(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) isDraggingFiles = false;
	}

	function onWorkspaceDrop(e: DragEvent) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragDepth = 0;
		isDraggingFiles = false;
		if (!isExporting) {
			void handleFiles(e.dataTransfer?.files ?? null);
		}
	}

	async function handleFiles(fileList: FileList | null) {
		if (!fileList || !worker) return;
		errorMessage = null;
		statusMessage = null;

		const files = Array.from(fileList);
		const supportedFiles = files.filter((f) => isPdfFile(f) || isImageFile(f));

		if (supportedFiles.length === 0) {
			errorMessage =
				'Please select valid PDF (.pdf) or image (.jpg, .jpeg, .png, .webp, .avif, .gif, .bmp) files.';
			return;
		}

		if (supportedFiles.length < files.length) {
			errorMessage = 'Some unsupported files were skipped. Only PDF and image files are accepted.';
		}

		clearHistory();

		for (const file of supportedFiles) {
			if (isPdfFile(file)) {
				await ingestPdfFile(file);
			} else {
				await ingestImageFile(file);
			}
		}
	}

	async function ingestPdfFile(file: File) {
		if (!worker) return;

		const sourceId = crypto.randomUUID();
		const colorIndex = nextColorIndex++;
		const controller = new AbortController();

		previewControllers.set(sourceId, controller);
		sourceFiles.set(sourceId, file);
		pendingIngestIds = [...pendingIngestIds, sourceId];

		const newSource: SourcePdfMeta = {
			id: sourceId,
			kind: 'pdf',
			name: file.name,
			size: file.size,
			pageCount: 0,
			colorIndex
		};

		sources = [...sources, newSource];

		try {
			const rawBuffer = await file.arrayBuffer();
			if (controller.signal.aborted || !sources.some((s) => s.id === sourceId)) {
				return;
			}

			const workerBuffer = rawBuffer.slice(0);
			worker.postMessage(
				{
					type: 'register-source',
					requestId: crypto.randomUUID(),
					sourceId,
					name: file.name,
					buffer: workerBuffer
				},
				[workerBuffer]
			);

			await renderPdfThumbnails(rawBuffer, {
				maxDimension: 280,
				signal: controller.signal,
				onMeta: (pageCount) => {
					if (controller.signal.aborted || !sources.some((s) => s.id === sourceId)) return;
					sources = sources.map((s) => (s.id === sourceId ? { ...s, pageCount } : s));

					const placeholders: PdfPageItem[] = Array.from({ length: pageCount }, (_, i) => ({
						id: crypto.randomUUID(),
						kind: 'pdf',
						sourceId,
						sourceName: file.name,
						colorIndex,
						sourcePageIndex: i,
						originalRotation: 0,
						rotationDelta: 0,
						selected: false,
						width: PAPER_SIZES_PT.a4.width,
						height: PAPER_SIZES_PT.a4.height,
						thumbnailUrl: null,
						thumbnailStatus: 'pending'
					}));

					pages = [...pages, ...placeholders];
					syncDefaultRanges();
				},
				onPage: (preview) => {
					if (controller.signal.aborted || !sources.some((s) => s.id === sourceId)) {
						URL.revokeObjectURL(preview.thumbnailUrl);
						return;
					}

					const hasTarget = pages.some(
						(p) => p.sourceId === sourceId && p.sourcePageIndex === preview.pageIndex
					);
					if (!hasTarget) {
						URL.revokeObjectURL(preview.thumbnailUrl);
						return;
					}

					trackThumbUrl(sourceId, preview.thumbnailUrl);
					pages = pages.map((p) =>
						p.sourceId === sourceId && p.sourcePageIndex === preview.pageIndex
							? {
									...p,
									width: preview.width,
									height: preview.height,
									originalRotation: preview.originalRotation,
									thumbnailUrl: preview.thumbnailUrl,
									thumbnailStatus: 'ready'
								}
							: p
					);
				},
				onPageError: (pageIndex) => {
					pages = pages.map((p) =>
						p.sourceId === sourceId && p.sourcePageIndex === pageIndex
							? { ...p, thumbnailStatus: 'error' }
							: p
					);
				}
			});
		} catch (err) {
			if (!controller.signal.aborted) {
				cleanupSource(sourceId, true);
				errorMessage = err instanceof Error ? err.message : `Failed to read "${file.name}".`;
			}
		} finally {
			previewControllers.delete(sourceId);
			pendingIngestIds = pendingIngestIds.filter((id) => id !== sourceId);
		}
	}

	async function ingestImageFile(file: File) {
		if (!worker) return;

		const sourceId = crypto.randomUUID();
		const colorIndex = nextColorIndex++;
		const controller = new AbortController();

		previewControllers.set(sourceId, controller);
		sourceFiles.set(sourceId, file);
		pendingIngestIds = [...pendingIngestIds, sourceId];

		const newSource: SourcePdfMeta = {
			id: sourceId,
			kind: 'image',
			name: file.name,
			size: file.size,
			pageCount: 1,
			colorIndex
		};

		sources = [...sources, newSource];

		try {
			const prepared = await prepareImageForPdf(file);

			if (controller.signal.aborted || !sources.some((s) => s.id === sourceId)) {
				URL.revokeObjectURL(prepared.thumbnailUrl);
				return;
			}

			trackThumbUrl(sourceId, prepared.thumbnailUrl);

			sources = sources.map((s) =>
				s.id === sourceId
					? {
							...s,
							size: prepared.originalSize,
							compactSize: prepared.compactSize,
							pageCount: 1
						}
					: s
			);

			const pageItem: PdfPageItem = {
				id: crypto.randomUUID(),
				kind: 'image',
				sourceId,
				sourceName: file.name,
				colorIndex,
				sourcePageIndex: 0,
				originalRotation: 0,
				rotationDelta: 0,
				selected: false,
				width: prepared.width,
				height: prepared.height,
				thumbnailUrl: prepared.thumbnailUrl,
				thumbnailStatus: 'ready'
			};

			pages = [...pages, pageItem];
			syncDefaultRanges();

			const transfer: Transferable[] = [prepared.originalBuffer];
			if (prepared.compactBuffer) {
				transfer.push(prepared.compactBuffer);
			}

			worker.postMessage(
				{
					type: 'register-image',
					requestId: crypto.randomUUID(),
					sourceId,
					name: file.name,
					mimeType: prepared.mimeType,
					width: prepared.width,
					height: prepared.height,
					originalBuffer: prepared.originalBuffer,
					compactBuffer: prepared.compactBuffer
				},
				transfer
			);
		} catch (err) {
			if (!controller.signal.aborted) {
				cleanupSource(sourceId, false);
				errorMessage = err instanceof Error ? err.message : `Failed to process "${file.name}".`;
			}
		} finally {
			previewControllers.delete(sourceId);
			pendingIngestIds = pendingIngestIds.filter((id) => id !== sourceId);
		}
	}

	function cleanupSource(sourceId: string, notifyWorker: boolean) {
		const controller = previewControllers.get(sourceId);
		if (controller) {
			controller.abort();
			previewControllers.delete(sourceId);
		}

		sourceFiles.delete(sourceId);
		pendingIngestIds = pendingIngestIds.filter((id) => id !== sourceId);
		revokeSourceThumbnails(sourceId);
		scrubSourceFromHistory(sourceId);

		if (previewPageItem?.sourceId === sourceId) {
			previewPageId = null;
		}

		pages = pages.filter((p) => p.sourceId !== sourceId);
		sources = sources.filter((s) => s.id !== sourceId);
		registeredSourceIds = registeredSourceIds.filter((id) => id !== sourceId);
		lastClickedIndex = -1;
		syncDefaultRanges();

		if (notifyWorker && worker) {
			worker.postMessage({
				type: 'remove-source',
				requestId: crypto.randomUUID(),
				sourceId
			});
		}
	}

	function handleRemoveSource(sourceId: string) {
		cleanupSource(sourceId, true);
	}

	function removeBlankPages() {
		if (blankPageCount === 0) return;
		pushHistory();
		if (previewPageItem?.kind === 'blank') {
			previewPageId = null;
		}
		pages = pages.filter((p) => p.kind !== 'blank');
		lastClickedIndex = -1;
		syncDefaultRanges();
	}

	function clearAll() {
		exportPrepToken++;
		activeExportRequestId = null;
		for (const controller of previewControllers.values()) {
			controller.abort();
		}
		previewControllers.clear();
		sourceFiles.clear();
		revokeAllTrackedThumbnails();

		pages = [];
		sources = [];
		registeredSourceIds = [];
		pendingIngestIds = [];
		clearHistory();
		lastClickedIndex = -1;

		outputName = '';
		exportTab = 'merge';
		splitMode = 'single';
		pagesPerSplit = 2;
		customRanges = '';
		rangeDirty = false;
		showSourceList = true;
		imageSettingsOpen = false;
		enhancePanelOpen = false;
		previewPageId = null;
		showInsertBlankModal = false;

		imageLayout = { ...DEFAULT_IMAGE_LAYOUT };
		enhancements = {
			pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
			watermark: { ...DEFAULT_WATERMARK },
			metadata: { ...DEFAULT_PDF_METADATA }
		};

		errorMessage = null;
		statusMessage = null;
		exportProgress = null;
		isExporting = false;
		isCancelling = false;

		worker?.postMessage({
			type: 'reset',
			requestId: crypto.randomUUID()
		});
	}

	function handleReorder(fromIndex: number, toIndex: number) {
		if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
		if (fromIndex >= pages.length || toIndex >= pages.length) return;

		pushHistory();
		const next = [...pages];
		const [moved] = next.splice(fromIndex, 1);
		next.splice(toIndex, 0, moved);
		pages = next;
		lastClickedIndex = -1;
	}

	function reversePages() {
		if (pages.length < 2) return;
		pushHistory();
		pages = [...pages].reverse();
		lastClickedIndex = -1;
	}

	function sortSources(direction: 'asc' | 'desc') {
		if (sources.length < 2) return;
		pushHistory();

		const sortedSources = [...sources].sort((a, b) => {
			const cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
			return direction === 'asc' ? cmp : -cmp;
		});

		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const rankBySource = new Map<string, number>();
		sortedSources.forEach((src, idx) => rankBySource.set(src.id, idx));

		const indexed = pages.map((item, originalIndex) => ({ item, originalIndex }));
		indexed.sort((a, b) => {
			const rankA =
				a.item.kind === 'blank'
					? Number.MAX_SAFE_INTEGER
					: (rankBySource.get(a.item.sourceId) ?? 0);
			const rankB =
				b.item.kind === 'blank'
					? Number.MAX_SAFE_INTEGER
					: (rankBySource.get(b.item.sourceId) ?? 0);
			if (rankA !== rankB) return rankA - rankB;
			return a.originalIndex - b.originalIndex;
		});

		sources = sortedSources;
		pages = indexed.map((entry) => entry.item);
		lastClickedIndex = -1;
	}

	function handleRotatePage(pageId: string, delta: number) {
		pushHistory();
		pages = pages.map((p) =>
			p.id === pageId ? { ...p, rotationDelta: normalizeRotation(p.rotationDelta + delta) } : p
		);
	}

	function rotateTargetPages(delta: number) {
		if (pages.length === 0) return;
		pushHistory();
		const hasSelection = selectedPages.length > 0;
		pages = pages.map((p) => {
			if (hasSelection && !p.selected) return p;
			return { ...p, rotationDelta: normalizeRotation(p.rotationDelta + delta) };
		});
	}

	function handleDuplicatePage(pageId: string) {
		const idx = pages.findIndex((p) => p.id === pageId);
		if (idx === -1) return;
		pushHistory();
		const original = pages[idx];
		const copy: PdfPageItem = {
			...original,
			id: crypto.randomUUID(),
			selected: false
		};
		const next = [...pages];
		next.splice(idx + 1, 0, copy);
		pages = next;
		lastClickedIndex = -1;
		syncDefaultRanges();
	}

	function duplicateSelectedPages() {
		if (selectedPages.length === 0) return;
		pushHistory();
		const next: PdfPageItem[] = [];
		for (const item of pages) {
			next.push(item);
			if (item.selected) {
				next.push({
					...item,
					id: crypto.randomUUID(),
					selected: false
				});
			}
		}
		pages = next;
		lastClickedIndex = -1;
		syncDefaultRanges();
	}

	function handleInsertBlank(config: InsertBlankConfig) {
		showInsertBlankModal = false;
		pushHistory();

		const blankItems: PdfPageItem[] = Array.from({ length: config.count }, () => ({
			id: crypto.randomUUID(),
			kind: 'blank',
			sourceId: BLANK_SOURCE_ID,
			sourceName: 'Blank Page',
			colorIndex: 0,
			sourcePageIndex: 0,
			originalRotation: 0,
			rotationDelta: 0,
			selected: false,
			width: config.width,
			height: config.height,
			thumbnailUrl: null,
			thumbnailStatus: 'ready'
		}));

		if (config.position === 'start') {
			pages = [...blankItems, ...pages];
		} else if (config.position === 'after-selected') {
			let lastSelectedIdx = -1;
			for (let i = 0; i < pages.length; i++) {
				if (pages[i].selected) lastSelectedIdx = i;
			}
			if (lastSelectedIdx >= 0) {
				const next = [...pages];
				next.splice(lastSelectedIdx + 1, 0, ...blankItems);
				pages = next;
			} else {
				pages = [...pages, ...blankItems];
			}
		} else {
			pages = [...pages, ...blankItems];
		}

		lastClickedIndex = -1;
		syncDefaultRanges();
		statusMessage = `Inserted ${config.count} blank page${config.count === 1 ? '' : 's'}.`;
	}

	function handleToggleSelect(pageId: string, shiftKey = false) {
		const clickedIdx = pages.findIndex((p) => p.id === pageId);
		if (clickedIdx === -1) return;

		if (shiftKey && lastClickedIndex >= 0 && lastClickedIndex < pages.length) {
			const start = Math.min(lastClickedIndex, clickedIdx);
			const end = Math.max(lastClickedIndex, clickedIdx);
			const targetState = !pages[clickedIdx].selected;
			pages = pages.map((p, i) => (i >= start && i <= end ? { ...p, selected: targetState } : p));
			lastClickedIndex = clickedIdx;
			return;
		}

		pages = pages.map((p, i) => (i === clickedIdx ? { ...p, selected: !p.selected } : p));
		lastClickedIndex = clickedIdx;
	}

	function handlePreviewToggleSelect(pageId: string) {
		handleToggleSelect(pageId, false);
	}

	function toggleSelectAll() {
		const nextState = !allSelected;
		pages = pages.map((p) => ({ ...p, selected: nextState }));
		lastClickedIndex = -1;
	}

	function selectByPattern(mode: 'odd' | 'even' | 'invert') {
		pages = pages.map((p, idx) => {
			if (mode === 'odd') return { ...p, selected: idx % 2 === 0 };
			if (mode === 'even') return { ...p, selected: idx % 2 === 1 };
			return { ...p, selected: !p.selected };
		});
		lastClickedIndex = -1;
	}

	function selectBySource(sourceId: string) {
		const matching = pages.filter((p) => p.sourceId === sourceId);
		if (matching.length === 0) return;
		const allMatchSelected = matching.every((p) => p.selected);
		pages = pages.map((p) => ({
			...p,
			selected: p.sourceId === sourceId ? !allMatchSelected : false
		}));
		lastClickedIndex = -1;
	}

	function handleRemovePage(pageId: string) {
		const idx = pages.findIndex((p) => p.id === pageId);
		if (idx === -1) return;

		pushHistory();
		const nextPages = pages.filter((p) => p.id !== pageId);
		pages = nextPages;
		lastClickedIndex = -1;

		if (previewPageId === pageId) {
			previewPageId =
				nextPages.length === 0 ? null : nextPages[Math.min(idx, nextPages.length - 1)].id;
		}

		syncDefaultRanges();
	}

	function removeSelectedPages() {
		if (selectedPages.length === 0) return;
		pushHistory();
		const nextPages = pages.filter((p) => !p.selected);
		pages = nextPages;
		lastClickedIndex = -1;

		if (previewPageId && !nextPages.some((p) => p.id === previewPageId)) {
			previewPageId = null;
		}

		syncDefaultRanges();
	}

	function handleOpenPreview(pageId: string) {
		previewPageId = pageId;
	}

	function handleNavigatePreview(offset: -1 | 1) {
		if (previewPageIndex === -1) return;
		const targetIdx = previewPageIndex + offset;
		if (targetIdx < 0 || targetIdx >= pages.length) return;
		previewPageId = pages[targetIdx].id;
	}

	function handleChangeExportTab(tab: ExportTab) {
		exportTab = tab;
	}

	function handleChangeOutputName(value: string) {
		outputName = value;
	}

	function handleChangeSplitMode(mode: SplitMode) {
		splitMode = mode;
	}

	function handleChangePagesPerSplit(value: number) {
		pagesPerSplit = value;
	}

	function handleExportMerge(onlySelected: boolean) {
		void exportMergedPdf(onlySelected);
	}

	function handleUpdateImageLayout(patch: Partial<ImageLayoutOptions>) {
		imageLayout = { ...imageLayout, ...patch };
	}

	function handleUpdatePageNumbers(patch: Partial<PageNumberOptions>) {
		enhancements = {
			...enhancements,
			pageNumbers: { ...enhancements.pageNumbers, ...patch }
		};
	}

	function handleUpdateWatermark(patch: Partial<WatermarkOptions>) {
		enhancements = {
			...enhancements,
			watermark: { ...enhancements.watermark, ...patch }
		};
	}

	function handleUpdateMetadata(patch: Partial<PdfMetadataOptions>) {
		enhancements = {
			...enhancements,
			metadata: { ...enhancements.metadata, ...patch }
		};
	}

	function handleResetEnhancements() {
		enhancements = {
			pageNumbers: { ...DEFAULT_EXPORT_ENHANCEMENTS.pageNumbers },
			watermark: { ...DEFAULT_EXPORT_ENHANCEMENTS.watermark },
			metadata: { ...DEFAULT_EXPORT_ENHANCEMENTS.metadata }
		};
	}

	function handleChangeCustomRanges(value: string) {
		rangeDirty = true;
		customRanges = value;
	}

	async function buildImageOverrides(
		targetSpecs: WorkerPageSpec[],
		prepToken: number
	): Promise<{ overrides: ImageOverrideSpec[]; transfer: Transferable[] } | null> {
		const needsReencode = imageLayout.quality === 'small' || imageLayout.grayscale;
		if (!needsReencode) {
			return { overrides: [], transfer: [] };
		}

		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const uniqueImageIds = new Set<string>();
		for (const spec of targetSpecs) {
			if (spec.kind === 'image') {
				uniqueImageIds.add(spec.sourceId);
			}
		}

		if (uniqueImageIds.size === 0) {
			return { overrides: [], transfer: [] };
		}

		const ids = Array.from(uniqueImageIds);
		const overrides: ImageOverrideSpec[] = [];
		const transfer: Transferable[] = [];

		for (let i = 0; i < ids.length; i++) {
			if (prepToken !== exportPrepToken || isCancelling) return null;
			const sourceId = ids[i];
			const file = sourceFiles.get(sourceId);
			if (!file) {
				throw new Error(
					'One of the original image handles is no longer available. Please re-add it.'
				);
			}

			exportProgress = `Processing image ${i + 1}/${ids.length}...`;
			const encoded = await encodeImageVariant(file, imageLayout.quality, imageLayout.grayscale);
			if (prepToken !== exportPrepToken || isCancelling) return null;

			overrides.push({
				sourceId,
				mimeType: encoded.mimeType,
				buffer: encoded.buffer
			});
			transfer.push(encoded.buffer);
		}

		return { overrides, transfer };
	}

	function cancelExport() {
		if (!isExporting || isCancelling) return;
		isCancelling = true;
		exportProgress = 'Cancelling...';

		if (!activeExportRequestId) {
			exportPrepToken++;
			isExporting = false;
			isCancelling = false;
			exportProgress = null;
			statusMessage = 'Export cancelled. Your workspace files are still loaded.';
			return;
		}

		worker?.postMessage({
			type: 'cancel-export',
			requestId: crypto.randomUUID()
		});
	}

	async function exportMergedPdf(onlySelected: boolean) {
		if (!worker || !allSourcesReady || isExporting) return;
		const targetPages = onlySelected ? selectedPages : pages;
		if (targetPages.length === 0) return;

		errorMessage = null;
		statusMessage = null;
		isExporting = true;
		isCancelling = false;
		exportProgress = 'Preparing PDF...';

		const prepToken = ++exportPrepToken;
		const specs = targetPages.map(toWorkerSpec);

		try {
			const prepared = await buildImageOverrides(specs, prepToken);
			if (!prepared || prepToken !== exportPrepToken || isCancelling) return;

			const requestId = crypto.randomUUID();
			activeExportRequestId = requestId;

			const baseName = sanitizeFilename(
				stripSupportedExt(outputName.trim() || defaultOutputName),
				'merged'
			);
			const filename = onlySelected ? `${baseName}-selected.pdf` : `${baseName}.pdf`;

			worker.postMessage(
				{
					type: 'build-pdf',
					requestId,
					outputName: filename,
					pages: specs,
					imageLayout: $state.snapshot(imageLayout),
					enhancements: $state.snapshot(enhancements),
					imageOverrides: prepared.overrides.length > 0 ? prepared.overrides : undefined
				},
				prepared.transfer
			);
		} catch (err) {
			activeExportRequestId = null;
			isExporting = false;
			isCancelling = false;
			exportProgress = null;
			errorMessage = err instanceof Error ? err.message : 'Failed to prepare images for export.';
		}
	}

	async function exportSplitZip() {
		if (!worker || !allSourcesReady || pages.length === 0 || isExporting) return;

		errorMessage = null;
		statusMessage = null;

		const baseName = splitBaseName;
		const groups: SplitGroupSpec[] = [];

		if (splitMode === 'single') {
			for (let i = 0; i < pages.length; i++) {
				groups.push({
					filename: formatSplitEntryFilename(baseName, i + 1, i + 1),
					pages: [toWorkerSpec(pages[i])]
				});
			}
		} else if (splitMode === 'fixed') {
			const chunkSize = Math.max(1, Math.floor(pagesPerSplit || 1));
			for (let i = 0; i < pages.length; i += chunkSize) {
				const slice = pages.slice(i, i + chunkSize);
				const startNum = i + 1;
				const endNum = i + slice.length;
				groups.push({
					filename: formatSplitEntryFilename(baseName, startNum, endNum),
					pages: slice.map(toWorkerSpec)
				});
			}
		} else {
			if (rangePreview.error || rangePreview.groups.length === 0) {
				rangeDirty = true;
				errorMessage = rangePreview.error ?? 'Invalid custom ranges.';
				return;
			}
			for (const indices of rangePreview.groups) {
				const startNum = indices[0] + 1;
				const endNum = indices[indices.length - 1] + 1;
				groups.push({
					filename: formatSplitEntryFilename(baseName, startNum, endNum),
					pages: indices.map((idx) => toWorkerSpec(pages[idx]))
				});
			}
		}

		isExporting = true;
		isCancelling = false;
		exportProgress = `Preparing ${groups.length} split PDF(s)...`;

		const prepToken = ++exportPrepToken;
		const allSpecs = groups.flatMap((g) => g.pages);

		try {
			const prepared = await buildImageOverrides(allSpecs, prepToken);
			if (!prepared || prepToken !== exportPrepToken || isCancelling) return;

			const requestId = crypto.randomUUID();
			activeExportRequestId = requestId;

			worker.postMessage(
				{
					type: 'split-zip',
					requestId,
					zipName: `${baseName}-split.zip`,
					groups,
					imageLayout: $state.snapshot(imageLayout),
					enhancements: $state.snapshot(enhancements),
					imageOverrides: prepared.overrides.length > 0 ? prepared.overrides : undefined
				},
				prepared.transfer
			);
		} catch (err) {
			activeExportRequestId = null;
			isExporting = false;
			isCancelling = false;
			exportProgress = null;
			errorMessage =
				err instanceof Error ? err.message : 'Failed to prepare images for split export.';
		}
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<input
	bind:this={fileInputEl}
	type="file"
	accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp"
	multiple
	class="hidden"
	onchange={(e) => {
		void handleFiles(e.currentTarget.files);
		e.currentTarget.value = '';
	}}
/>

<div class="mx-auto w-full px-4 sm:px-6 {!hasWorkspaceData ? 'max-w-6xl py-8' : 'max-w-7xl py-4'}">
	{#if !hasWorkspaceData}
		<header class="mb-6 text-center">
			<h1 class="text-3xl font-bold tracking-tight text-slate-900">PDF Toolkit</h1>
			<p class="mt-2 text-sm text-slate-600">
				Merge, split, rotate, reorder, watermark, and number PDFs directly in your browser. 100%
				private with zero server uploads.
			</p>
		</header>
	{/if}

	<!-- Feedback Banners -->
	{#if errorMessage}
		<div
			role="alert"
			class="mb-3 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 sm:text-sm"
		>
			<span>{errorMessage}</span>
			<button
				type="button"
				onclick={() => (errorMessage = null)}
				aria-label="Dismiss error"
				class="shrink-0 cursor-pointer text-xs font-semibold text-red-600 hover:text-red-800"
			>
				Dismiss
			</button>
		</div>
	{/if}

	{#if statusMessage}
		<div
			class="mb-3 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 sm:text-sm"
		>
			<span>{statusMessage}</span>
			<button
				type="button"
				onclick={() => (statusMessage = null)}
				aria-label="Dismiss message"
				class="shrink-0 cursor-pointer text-xs font-semibold text-emerald-700 hover:text-emerald-900"
			>
				Dismiss
			</button>
		</div>
	{/if}

	{#if !hasWorkspaceData}
		<!-- Initial Empty Dropzone -->
		<button
			type="button"
			onclick={() => fileInputEl?.click()}
			ondragover={(e) => {
				e.preventDefault();
				isDraggingFiles = true;
			}}
			ondragleave={() => (isDraggingFiles = false)}
			ondrop={(e) => {
				e.preventDefault();
				isDraggingFiles = false;
				void handleFiles(e.dataTransfer?.files ?? null);
			}}
			class="flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition {isDraggingFiles
				? 'border-indigo-500 bg-indigo-50'
				: 'border-slate-300 bg-white hover:border-indigo-400 hover:bg-slate-50/80'}"
		>
			<div
				class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-600/15 ring-inset"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-7 w-7"
					aria-hidden="true"
				>
					<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
					<path d="M14 2v4a2 2 0 0 0 2 2h4" />
					<path d="M10 9H8" />
					<path d="M16 13H8" />
					<path d="M16 17H8" />
				</svg>
			</div>
			<p class="text-base font-semibold text-slate-800">
				Drag &amp; drop PDF or image files here, or click to browse
			</p>
			<p class="mt-1.5 text-xs text-slate-500">
				Accepts .pdf, .jpg, .jpeg, .png, .webp, .avif, .gif, and .bmp — mix documents and photos
				freely
			</p>
		</button>
	{:else}
		<!-- Active Workspace (Whole-page file dropzone) -->
		<div
			role="region"
			aria-label="PDF workspace"
			ondragenter={onWorkspaceDragEnter}
			ondragover={onWorkspaceDragOver}
			ondragleave={onWorkspaceDragLeave}
			ondrop={onWorkspaceDrop}
			class="relative space-y-4"
		>
			{#if isDraggingFiles}
				<div
					class="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-indigo-500 bg-indigo-50/90 backdrop-blur-[2px]"
				>
					<div class="rounded-xl bg-white px-6 py-4 text-center shadow-lg ring-1 ring-indigo-200">
						<p class="text-sm font-bold text-indigo-700">Drop PDF or image files to add them</p>
						<p class="mt-0.5 text-xs text-slate-500">
							New pages are appended to the end of your grid
						</p>
					</div>
				</div>
			{/if}

			<!-- Compact Top Bar + Collapsible Source Chips -->
			<SourceFilesBar
				{sources}
				{registeredSourceIds}
				totalPages={pages.length}
				{blankPageCount}
				{allSourcesReady}
				{showSourceList}
				imageQuality={imageLayout.quality}
				disabled={isExporting}
				ontoggleList={() => (showSourceList = !showSourceList)}
				onaddFiles={() => fileInputEl?.click()}
				onopenInsertBlank={() => (showInsertBlankModal = true)}
				onsortSources={sortSources}
				onselectSource={selectBySource}
				onremoveSource={handleRemoveSource}
				onselectBlank={() => selectBySource(BLANK_SOURCE_ID)}
				onremoveBlank={removeBlankPages}
				onclearAll={clearAll}
			/>

			<!-- Two-Column Studio Workspace -->
			<div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
				<!-- Left Main Column: Sticky Toolbar + Thumbnail Grid -->
				<div class="min-w-0 space-y-3">
					<div
						class="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-sm"
					>
						<!-- Selection Group -->
						<div class="flex flex-wrap items-center gap-1.5 text-xs">
							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								onclick={toggleSelectAll}
								class="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
							>
								{allSelected ? 'Deselect' : 'Select All'}
							</button>

							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								title="Select odd pages (1, 3, 5...)"
								onclick={() => selectByPattern('odd')}
								class="hidden cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1.5 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:inline-block"
							>
								Odd
							</button>

							<button
								type="button"
								disabled={isExporting || pages.length < 2}
								title="Select even pages (2, 4, 6...)"
								onclick={() => selectByPattern('even')}
								class="hidden cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1.5 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:inline-block"
							>
								Even
							</button>

							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								title="Invert current selection"
								onclick={() => selectByPattern('invert')}
								class="hidden cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1.5 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 md:inline-block"
							>
								Invert
							</button>

							{#if selectedPages.length > 0}
								<span
									class="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700 tabular-nums ring-1 ring-indigo-600/15 ring-inset"
								>
									{selectedPages.length} selected
								</span>
							{/if}
						</div>

						<!-- Manipulation, History & Density Group -->
						<div class="flex flex-wrap items-center gap-1.5 text-xs">
							<!-- Undo / Redo -->
							<div class="flex items-center overflow-hidden rounded-md border border-slate-200">
								<button
									type="button"
									disabled={!canUndo}
									title="Undo (Ctrl+Z)"
									aria-label="Undo"
									onclick={undo}
									class="flex h-7 w-7 cursor-pointer items-center justify-center bg-white text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
								>
									<svg
										xmlns="http://www.w3.org/2000/svg"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										class="h-3.5 w-3.5"
										aria-hidden="true"
									>
										<path d="M9 14 4 9l5-5" />
										<path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
									</svg>
								</button>
								<button
									type="button"
									disabled={!canRedo}
									title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
									aria-label="Redo"
									onclick={redo}
									class="flex h-7 w-7 cursor-pointer items-center justify-center border-l border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
								>
									<svg
										xmlns="http://www.w3.org/2000/svg"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										class="h-3.5 w-3.5"
										aria-hidden="true"
									>
										<path d="m15 14 5-5-5-5" />
										<path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
									</svg>
								</button>
							</div>

							<!-- Reverse order -->
							<button
								type="button"
								disabled={isExporting || pages.length < 2}
								title="Reverse page order"
								aria-label="Reverse page order"
								onclick={reversePages}
								class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-3.5 w-3.5"
									aria-hidden="true"
								>
									<path d="m3 16 4 4 4-4" />
									<path d="M7 20V4" />
									<path d="m21 8-4-4-4 4" />
									<path d="M17 4v16" />
								</svg>
								<span class="hidden xl:inline">Reverse</span>
							</button>

							<!-- Rotate left / right -->
							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								title={`Rotate ${selectedPages.length > 0 ? 'selected' : 'all'} pages left 90° (Shift+R)`}
								aria-label={`Rotate ${selectedPages.length > 0 ? 'selected' : 'all'} pages left`}
								onclick={() => rotateTargetPages(-90)}
								class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-3.5 w-3.5"
									aria-hidden="true"
								>
									<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
									<path d="M3 3v5h5" />
								</svg>
								<span class="hidden sm:inline">{selectedPages.length > 0 ? 'Sel' : 'All'}</span>
							</button>

							<button
								type="button"
								disabled={isExporting || pages.length === 0}
								title={`Rotate ${selectedPages.length > 0 ? 'selected' : 'all'} pages right 90° (R)`}
								aria-label={`Rotate ${selectedPages.length > 0 ? 'selected' : 'all'} pages right`}
								onclick={() => rotateTargetPages(90)}
								class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-3.5 w-3.5"
									aria-hidden="true"
								>
									<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
									<path d="M21 3v5h-5" />
								</svg>
								<span class="hidden sm:inline">{selectedPages.length > 0 ? 'Sel' : 'All'}</span>
							</button>

							{#if selectedPages.length > 0}
								<button
									type="button"
									disabled={isExporting}
									title="Duplicate selected pages (D)"
									onclick={duplicateSelectedPages}
									class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
								>
									<svg
										xmlns="http://www.w3.org/2000/svg"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										class="h-3.5 w-3.5"
										aria-hidden="true"
									>
										<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
										<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
									</svg>
									<span class="hidden xl:inline">Duplicate</span>
								</button>

								<button
									type="button"
									disabled={isExporting}
									title="Delete selected pages (Delete)"
									onclick={removeSelectedPages}
									class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
								>
									<svg
										xmlns="http://www.w3.org/2000/svg"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										class="h-3.5 w-3.5"
										aria-hidden="true"
									>
										<path d="M3 6h18" />
										<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
										<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
									</svg>
									<span class="tabular-nums">({selectedPages.length})</span>
								</button>
							{/if}

							<!-- Grid Density -->
							<div
								role="group"
								aria-label="Thumbnail size"
								class="hidden items-center overflow-hidden rounded-md border border-slate-200 sm:flex"
							>
								{#each densityOptions as opt (opt.value)}
									<button
										type="button"
										title={`Thumbnail size: ${opt.value}`}
										onclick={() => (gridDensity = opt.value)}
										class="h-7 w-6.5 cursor-pointer text-[11px] font-semibold transition {gridDensity ===
										opt.value
											? 'bg-slate-900 text-white'
											: 'bg-white text-slate-600 hover:bg-slate-50'}"
									>
										{opt.label}
									</button>
								{/each}
							</div>
						</div>
					</div>

					<!-- Subtle keyboard hint -->
					<p class="hidden px-1 text-[11px] text-slate-400 sm:block">
						Drag to reorder • Click to select (Shift+Click for range) • Shortcuts:
						<span class="font-mono text-slate-500">R</span> rotate,
						<span class="font-mono text-slate-500">D</span> duplicate,
						<span class="font-mono text-slate-500">Del</span> remove,
						<span class="font-mono text-slate-500">Ctrl+Z/Y</span> undo/redo
					</p>

					<!-- Initial Reading State, Empty Grid State, or Page Grid -->
					{#if pages.length === 0 && isReadingPages}
						<div
							class="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center"
						>
							<div
								class="mb-3 h-7 w-7 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600"
								aria-hidden="true"
							></div>
							<p class="text-sm font-semibold text-slate-800">Reading pages locally...</p>
							<p class="mt-1 text-xs text-slate-500">
								Thumbnails appear automatically as soon as your files are decoded.
							</p>
						</div>
					{:else if pages.length === 0}
						<div
							class="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center"
						>
							<div
								class="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="1.75"
									stroke-linecap="round"
									stroke-linejoin="round"
									class="h-6 w-6"
									aria-hidden="true"
								>
									<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
									<path d="M14 2v4a2 2 0 0 0 2 2h4" />
									<path d="m9.5 12.5 5 5" />
									<path d="m14.5 12.5-5 5" />
								</svg>
							</div>
							<p class="text-sm font-semibold text-slate-800">No pages in the workspace</p>
							<p class="mt-1 max-w-md text-xs text-slate-500">
								{#if sources.length > 0}
									All pages were removed from the grid, but your source file(s) remain loaded so Undo
									still works. Restore them, insert a blank page, add more files, or clear all.
								{:else}
									Insert a blank page, add PDF or image files, or restore your previous pages.
								{/if}
							</p>
							<div class="mt-4 flex flex-wrap items-center justify-center gap-2">
								{#if canUndo}
									<button
										type="button"
										onclick={undo}
										class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
									>
										<svg
											xmlns="http://www.w3.org/2000/svg"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
											stroke-linejoin="round"
											class="h-3.5 w-3.5"
											aria-hidden="true"
										>
											<path d="M9 14 4 9l5-5" />
											<path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
										</svg>
										Undo Delete
									</button>
								{/if}
								<button
									type="button"
									disabled={isExporting}
									onclick={() => (showInsertBlankModal = true)}
									class="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
								>
									Insert Blank
								</button>
								<button
									type="button"
									disabled={isExporting}
									onclick={() => fileInputEl?.click()}
									class="cursor-pointer rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
								>
									Add PDF / Images
								</button>
								<button
									type="button"
									disabled={isExporting}
									onclick={clearAll}
									class="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
								>
									Clear All
								</button>
							</div>
						</div>
					{:else}
						<PageGrid
							{pages}
							disabled={isExporting}
							density={gridDensity}
							grayscaleImages={imageLayout.grayscale}
							onreorder={handleReorder}
							onrotate={handleRotatePage}
							onduplicate={handleDuplicatePage}
							onpreview={handleOpenPreview}
							ontoggleSelect={handleToggleSelect}
							onremove={handleRemovePage}
						/>
					{/if}
				</div>

				<!-- Right Sticky Sidebar -->
				<ExportSidebar
					bind:exportPanelEl
					{exportTab}
					onchangeTab={handleChangeExportTab}
					{outputName}
					onchangeOutputName={handleChangeOutputName}
					{defaultOutputBaseName}
					{splitBaseName}
					{splitZipPreviewName}
					{splitMode}
					onchangeSplitMode={handleChangeSplitMode}
					{pagesPerSplit}
					onchangePagesPerSplit={handleChangePagesPerSplit}
					{customRanges}
					onchangeCustomRanges={handleChangeCustomRanges}
					{rangePreview}
					{rangeDirty}
					{fixedSplitCount}
					pageCount={pages.length}
					selectedCount={selectedPages.length}
					{allSourcesReady}
					{isExporting}
					{isCancelling}
					{exportProgress}
					{mergeDisabledReason}
					{splitDisabledReason}
					onexportMerge={handleExportMerge}
					onexportSplit={() => void exportSplitZip()}
					oncancelExport={cancelExport}
					{hasImageSources}
					imageCount={imageSources.length}
					{hasPdfSources}
					{imageLayout}
					{imageSizeStats}
					{imageSettingsOpen}
					ontoggleImageSettings={() => (imageSettingsOpen = !imageSettingsOpen)}
					onupdateImageLayout={handleUpdateImageLayout}
					{enhancements}
					{enhancePanelOpen}
					ontoggleEnhancePanel={() => (enhancePanelOpen = !enhancePanelOpen)}
					onupdatePageNumbers={handleUpdatePageNumbers}
					onupdateWatermark={handleUpdateWatermark}
					onupdateMetadata={handleUpdateMetadata}
					onresetEnhancements={handleResetEnhancements}
				/>
			</div>

			<!-- Mobile Quick Jump to Export Panel -->
			{#if pages.length > 0}
				<div
					class="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-900/95 px-4 py-2.5 text-white shadow-lg backdrop-blur-sm lg:hidden"
				>
					<div class="min-w-0 text-xs">
						<span class="font-semibold tabular-nums">
							{pages.length} page{pages.length === 1 ? '' : 's'}
						</span>
						{#if selectedPages.length > 0}
							<span class="ml-1.5 text-indigo-300 tabular-nums">
								({selectedPages.length} selected)
							</span>
						{/if}
					</div>
					<button
						type="button"
						onclick={scrollToExport}
						class="shrink-0 cursor-pointer rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
					>
						Export
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>

<!-- High-Resolution Preview Modal -->
{#if previewPageItem && previewPageIndex >= 0}
	<PagePreviewModal
		pageItem={previewPageItem}
		pageIndex={previewPageIndex}
		totalPages={pages.length}
		sourceFile={previewSourceFile}
		grayscaleImages={imageLayout.grayscale}
		disabled={isExporting}
		onclose={() => (previewPageId = null)}
		onnavigate={handleNavigatePreview}
		ontoggleSelect={handlePreviewToggleSelect}
		onrotate={handleRotatePage}
		onduplicate={handleDuplicatePage}
		onremove={handleRemovePage}
	/>
{/if}

<!-- Insert Blank Page Modal -->
{#if showInsertBlankModal}
	<InsertBlankModal
		hasSelection={selectedPages.length > 0}
		{referenceDimensions}
		oncancel={() => (showInsertBlankModal = false)}
		oninsert={handleInsertBlank}
	/>
{/if}

<!-- Leave Confirmation Modal -->
{#if showLeaveModal}
	<LeaveConfirmModal
		sourceCount={sources.length}
		pageCount={pages.length}
		oncancel={cancelLeave}
		onconfirm={() => void confirmLeave()}
	/>
{/if}
