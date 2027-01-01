export interface ParsedRangesResult {
	groups: number[][];
	error: string | null;
}

const RANGE_PATTERN = /^(\d+)(?:\s*-\s*(\d+))?$/;

export function parseCustomRanges(input: string, totalPages: number): ParsedRangesResult {
	const trimmed = input.trim();
	if (!trimmed) {
		return { groups: [], error: 'Enter at least one range (e.g., 1-2, 3, 4-5).' };
	}

	const parts = trimmed
		.split(',')
		.map((part) => part.trim())
		.filter((part) => part.length > 0);

	if (parts.length === 0) {
		return { groups: [], error: 'Enter at least one valid page range.' };
	}

	const groups: number[][] = [];

	for (const part of parts) {
		const match = RANGE_PATTERN.exec(part);
		if (!match) {
			return {
				groups: [],
				error: `Invalid format "${part}". Use single pages (3) or ranges (1-4).`
			};
		}

		const start = Number(match[1]);
		const end = match[2] ? Number(match[2]) : start;

		if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
			return {
				groups: [],
				error: `Range "${part}" is out of bounds (available: 1-${totalPages}).`
			};
		}

		if (start > end) {
			return {
				groups: [],
				error: `Range "${part}" must go from smaller to larger page number.`
			};
		}

		const indices: number[] = [];
		for (let num = start; num <= end; num++) {
			indices.push(num - 1);
		}
		groups.push(indices);
	}

	return { groups, error: null };
}

export function buildOddRangeString(totalPages: number): string {
	const parts: string[] = [];
	for (let i = 1; i <= totalPages; i += 2) {
		parts.push(String(i));
	}
	return parts.join(', ');
}

export function buildEvenRangeString(totalPages: number): string {
	const parts: string[] = [];
	for (let i = 2; i <= totalPages; i += 2) {
		parts.push(String(i));
	}
	return parts.join(', ');
}

export function buildHalfSplitRangeString(totalPages: number): string {
	if (totalPages <= 1) return totalPages === 1 ? '1' : '';
	const mid = Math.ceil(totalPages / 2);
	const first = mid === 1 ? '1' : `1-${mid}`;
	const second = mid + 1 === totalPages ? String(totalPages) : `${mid + 1}-${totalPages}`;
	return `${first}, ${second}`;
}

export function buildDefaultRangeString(totalPages: number): string {
	if (totalPages <= 0) return '';
	if (totalPages === 1) return '1';
	return buildHalfSplitRangeString(totalPages);
}

export function formatSplitEntryFilename(
	baseName: string,
	startNum: number,
	endNum: number
): string {
	return startNum === endNum
		? `${baseName}_page-${startNum}.pdf`
		: `${baseName}_pages-${startNum}-${endNum}.pdf`;
}
