<script lang="ts">
	interface Props {
		sourceCount: number;
		pageCount: number;
		oncancel: () => void;
		onconfirm: () => void;
	}

	let { sourceCount, pageCount, oncancel, onconfirm }: Props = $props();

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			oncancel();
		}
	}

	$effect(() => {
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = previousOverflow;
		};
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
	<button
		type="button"
		tabindex="-1"
		aria-label="Cancel navigation"
		onclick={oncancel}
		class="fixed inset-0 cursor-pointer bg-slate-900/50 backdrop-blur-sm"
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="leave-modal-title"
		class="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
	>
		<div class="flex items-start gap-3">
			<div
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-5 w-5"
					aria-hidden="true"
				>
					<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
					<path d="M12 9v4" />
					<path d="M12 17h.01" />
				</svg>
			</div>

			<div class="flex-1">
				<h2 id="leave-modal-title" class="text-base font-bold text-slate-900">
					Leave toolkit and reset workspace?
				</h2>
				<p class="mt-1.5 text-sm leading-relaxed text-slate-600">
					You currently have <strong>{sourceCount} file(s)</strong> ({pageCount} page{pageCount ===
					1
						? ''
						: 's'}) loaded in memory. Navigating away will terminate the local worker and discard
					your current order, rotations, and settings.
				</p>
				<p class="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
					Tip: Stay on this page and download your merged PDF or split ZIP archive first if you want
					to keep your changes.
				</p>
			</div>
		</div>

		<div class="mt-5 flex flex-wrap justify-end gap-2">
			<button
				type="button"
				onclick={oncancel}
				class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
			>
				Stay &amp; Keep Files
			</button>
			<button
				type="button"
				onclick={onconfirm}
				class="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-red-700"
			>
				Leave &amp; Reset
			</button>
		</div>
	</div>
</div>
