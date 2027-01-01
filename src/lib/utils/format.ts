import {
	BLANK_BADGE_STYLE,
	SOURCE_BADGE_STYLES,
	type PdfPageItem,
	type SourceKind
} from '../types/pdf';

const SUPPORTED_EXTENSIONS = /\.(pdf|jpg|jpeg|png|webp|avif|gif|bmp)$/i;
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*]/g;
const PT_TO_MM = 0.352778;

export function stripSupportedExt(name: string): string {
	return name.replace(SUPPORTED_EXTENSIONS, '').trim() || 'document';
}

export function sanitizeFilename(raw: string, fallback = 'document'): string {
	let cleaned = '';
	for (let i = 0; i < raw.length; i++) {
		const code = raw.charCodeAt(i);
		cleaned += code < 32 ? '-' : raw[i];
	}

	cleaned = cleaned
		.replace(ILLEGAL_FILENAME_CHARS, '-')
		.replace(/\s+/g, ' ')
		.replace(/^[.\s]+|[.\s]+$/g, '')
		.slice(0, 120)
		.trim();

	return cleaned || fallback;
}

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	const k = 1024;
	const sizes = ['B', 'KB', 'MB', 'GB'];
	const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
	return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

export function normalizeRotation(angle: number): number {
	return ((angle % 360) + 360) % 360;
}

export function normalizePath(pathname: string): string {
	if (pathname.length > 1 && pathname.endsWith('/')) {
		return pathname.slice(0, -1);
	}
	return pathname;
}

export function getBadgeClass(colorIndex: number, kind?: SourceKind): string {
	if (kind === 'blank') return BLANK_BADGE_STYLE;
	return SOURCE_BADGE_STYLES[Math.abs(colorIndex) % SOURCE_BADGE_STYLES.length];
}

export function getEffectiveDimensions(page: PdfPageItem): { width: number; height: number } {
	const rotated = normalizeRotation(page.rotationDelta);
	if (rotated === 90 || rotated === 270) {
		return { width: page.height, height: page.width };
	}
	return { width: page.width, height: page.height };
}

export function formatDimensions(page: PdfPageItem): string {
	const { width, height } = getEffectiveDimensions(page);
	if (page.kind === 'image') {
		return `${Math.round(width)} × ${Math.round(height)} px`;
	}
	const wMm = Math.round(width * PT_TO_MM);
	const hMm = Math.round(height * PT_TO_MM);
	return `${Math.round(width)} × ${Math.round(height)} pt (${wMm} × ${hMm} mm)`;
}
