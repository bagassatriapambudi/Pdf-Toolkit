/**
 * Shared types and defaults for PDF Toolkit UI, previewers, image preprocessor, and Web Worker.
 */

export type SourceKind = 'pdf' | 'image' | 'blank';
export type SupportedImageMime = 'image/jpeg' | 'image/png';

export type ImagePageSize = 'fit' | 'a4' | 'letter';
export type ImageOrientation = 'auto' | 'portrait' | 'landscape';
export type ImageMargin = 'none' | 'small' | 'medium';
export type ImageFitMode = 'contain' | 'cover';
export type ImageQualityMode = 'original' | 'compact' | 'small';

export type GridDensity = 'compact' | 'normal' | 'large';
export type BlankPageSizePreset = 'a4' | 'letter' | 'match';
export type BlankPageOrientation = 'portrait' | 'landscape';

export interface ImageLayoutOptions {
	pageSize: ImagePageSize;
	orientation: ImageOrientation;
	margin: ImageMargin;
	fitMode: ImageFitMode;
	quality: ImageQualityMode;
	grayscale: boolean;
}

export const DEFAULT_IMAGE_LAYOUT: ImageLayoutOptions = {
	pageSize: 'a4',
	orientation: 'auto',
	margin: 'small',
	fitMode: 'contain',
	quality: 'compact',
	grayscale: false
};

export type PageNumberPosition =
	'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-center' | 'top-right' | 'top-left';

export type PageNumberFormat = 'number' | 'x-of-y' | 'page-x-of-y';
export type PageNumberColor = 'slate' | 'black' | 'gray';

export interface PageNumberOptions {
	enabled: boolean;
	position: PageNumberPosition;
	format: PageNumberFormat;
	prefix: string;
	startAt: number;
	skipFirst: boolean;
	fontSize: number;
	color: PageNumberColor;
}

export const DEFAULT_PAGE_NUMBERS: PageNumberOptions = {
	enabled: false,
	position: 'bottom-center',
	format: 'x-of-y',
	prefix: '',
	startAt: 1,
	skipFirst: false,
	fontSize: 10,
	color: 'slate'
};

export type WatermarkColor = 'gray' | 'red' | 'indigo' | 'slate';
export type WatermarkAngle = -45 | 0;

export interface WatermarkOptions {
	enabled: boolean;
	text: string;
	opacity: number;
	fontSize: number;
	angle: WatermarkAngle;
	color: WatermarkColor;
}

export const DEFAULT_WATERMARK: WatermarkOptions = {
	enabled: false,
	text: 'CONFIDENTIAL',
	opacity: 0.2,
	fontSize: 48,
	angle: -45,
	color: 'gray'
};

export interface PdfMetadataOptions {
	title: string;
	author: string;
	subject: string;
	keywords: string;
}

export const DEFAULT_PDF_METADATA: PdfMetadataOptions = {
	title: '',
	author: '',
	subject: '',
	keywords: ''
};

export interface ExportEnhancements {
	pageNumbers: PageNumberOptions;
	watermark: WatermarkOptions;
	metadata: PdfMetadataOptions;
}

export const DEFAULT_EXPORT_ENHANCEMENTS: ExportEnhancements = {
	pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
	watermark: { ...DEFAULT_WATERMARK },
	metadata: { ...DEFAULT_PDF_METADATA }
};

export const BLANK_SOURCE_ID = '__blank__';

export interface SourcePdfMeta {
	id: string;
	kind: Exclude<SourceKind, 'blank'>;
	name: string;
	size: number;
	/** Estimated byte size when Compact mode is selected (images only). */
	compactSize?: number;
	pageCount: number;
	colorIndex: number;
}

export interface PdfPageItem {
	/** Unique instance ID for this page inside the workspace grid. */
	id: string;
	/** Whether this item comes from a PDF document, an image file, or a blank page. */
	kind: SourceKind;
	/** ID of the parent source file (or BLANK_SOURCE_ID for inserted blank pages). */
	sourceId: string;
	/** Original filename of the parent file or label for blank pages. */
	sourceName: string;
	/** Visual badge index matching the parent source file. */
	colorIndex: number;
	/** 0-based page index inside the original PDF (always 0 for images and blank pages). */
	sourcePageIndex: number;
	/** Intrinsic rotation embedded in the source PDF (0, 90, 180, 270). */
	originalRotation: number;
	/** Additional clockwise rotation applied by the user (0, 90, 180, 270). */
	rotationDelta: number;
	/** Whether this page is currently selected for bulk actions or extraction. */
	selected: boolean;
	/** Display width in PDF points (PDF/blank) or natural pixels (image). */
	width: number;
	/** Display height in PDF points (PDF/blank) or natural pixels (image). */
	height: number;
	/** Object URL pointing to the rendered thumbnail image (WebP/JPEG). */
	thumbnailUrl: string | null;
	/** Current rendering state of the thumbnail preview. */
	thumbnailStatus: 'pending' | 'ready' | 'error';
}

export interface WorkerPageSpec {
	kind: SourceKind;
	sourceId: string;
	sourcePageIndex: number;
	rotationDelta: number;
	/** Page width in PDF points (used when kind === 'blank'). */
	blankWidth?: number;
	/** Page height in PDF points (used when kind === 'blank'). */
	blankHeight?: number;
}

export interface ImageOverrideSpec {
	sourceId: string;
	mimeType: SupportedImageMime;
	buffer: ArrayBuffer;
}

export interface SplitGroupSpec {
	/** Output PDF filename inside the ZIP archive (e.g. "report_pages-1-3.pdf"). */
	filename: string;
	pages: WorkerPageSpec[];
}

export type PdfWorkerRequest =
	| {
			type: 'register-source';
			requestId: string;
			sourceId: string;
			name: string;
			buffer: ArrayBuffer;
	  }
	| {
			type: 'register-image';
			requestId: string;
			sourceId: string;
			name: string;
			mimeType: SupportedImageMime;
			width: number;
			height: number;
			originalBuffer: ArrayBuffer;
			/** Optional smaller JPEG buffer for Compact mode (null when original is already smaller). */
			compactBuffer: ArrayBuffer | null;
	  }
	| {
			type: 'remove-source';
			requestId: string;
			sourceId: string;
	  }
	| {
			type: 'reset';
			requestId: string;
	  }
	| {
			type: 'cancel-export';
			requestId: string;
	  }
	| {
			type: 'build-pdf';
			requestId: string;
			outputName: string;
			pages: WorkerPageSpec[];
			imageLayout: ImageLayoutOptions;
			enhancements: ExportEnhancements;
			imageOverrides?: ImageOverrideSpec[];
	  }
	| {
			type: 'split-zip';
			requestId: string;
			zipName: string;
			groups: SplitGroupSpec[];
			imageLayout: ImageLayoutOptions;
			enhancements: ExportEnhancements;
			imageOverrides?: ImageOverrideSpec[];
	  };

export type PdfWorkerResponse =
	| {
			type: 'source-registered';
			requestId: string;
			sourceId: string;
			pageCount: number;
	  }
	| {
			type: 'source-removed';
			requestId: string;
			sourceId: string;
	  }
	| {
			type: 'reset-done';
			requestId: string;
	  }
	| {
			type: 'export-ready';
			requestId: string;
			filename: string;
			mimeType: 'application/pdf' | 'application/zip';
			buffer: ArrayBuffer;
			pageCount: number;
			fileCount: number;
	  }
	| {
			type: 'export-cancelled';
			requestId: string;
	  }
	| {
			type: 'progress';
			requestId: string;
			current: number;
			total: number;
			label: string;
	  }
	| {
			type: 'error';
			requestId: string;
			error: string;
			sourceId?: string;
	  };

/** Subtle palette classes used to color-code pages by source file. */
export const SOURCE_BADGE_STYLES = [
	'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
	'bg-sky-50 text-sky-700 ring-sky-600/20',
	'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
	'bg-amber-50 text-amber-700 ring-amber-600/20',
	'bg-violet-50 text-violet-700 ring-violet-600/20',
	'bg-slate-100 text-slate-700 ring-slate-500/20'
] as const;

export const BLANK_BADGE_STYLE = 'bg-slate-100 text-slate-600 ring-slate-400/30';

export const PAPER_SIZES_PT = {
	a4: { width: 595.28, height: 841.89 },
	letter: { width: 612, height: 792 }
} as const;

export type ExportTab = 'merge' | 'split';
export type SplitMode = 'single' | 'fixed' | 'ranges';

export interface ImageSizeStats {
	originalTotal: number;
	compactTotal: number;
	savedBytes: number;
	savedPercent: number;
	readyCount: number;
}

export type InsertBlankPosition = 'end' | 'start' | 'after-selected';

export interface InsertBlankConfig {
	width: number;
	height: number;
	count: number;
	position: InsertBlankPosition;
}
