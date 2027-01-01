<script lang="ts">
	import { resolve } from '$app/paths';
	import avatar from '#lib/assets/125743117.webp';

	interface DependencyCredit {
		name: string;
		role: string;
		description: string;
		license: string;
		url: string;
	}

	const developer = {
		description:
			'Most of the code in the project you see here was written by AI, my role was limited to auditing the generated code, spotting mistakes, fixing errors, debugging and ensuring that the code functions as intended according to the initial requirements.',
		ctaText: 'See me more here',
		avatarUrl: avatar,
		websiteUrl: 'https://bagassatriapambudi.github.io/'
	};

	const dependencies: DependencyCredit[] = [
		{
			name: 'pdf-lib',
			role: 'Client-Side PDF Manipulation',
			description:
				'Creates and modifies PDF documents purely in JavaScript, powering page merging, extraction, splitting, deletion, rotation, reordering, blank pages, page numbers, watermarks, metadata, and image embedding inside a Web Worker.',
			license: 'MIT',
			url: 'https://www.npmjs.com/package/pdf-lib'
		},
		{
			name: 'pdfjs-dist',
			role: 'PDF Thumbnail & Zoom Renderer',
			description:
				"Mozilla's PDF.js library bundled with its local worker in static/ to render crisp thumbnails and on-demand high-resolution page previews directly onto HTML5 canvas without external CDN requests.",
			license: 'Apache-2.0',
			url: 'https://www.npmjs.com/package/pdfjs-dist'
		},
		{
			name: 'fflate',
			role: 'Client-Side ZIP Archiver',
			description:
				'Lightweight, fast JavaScript archiving library used to bundle split PDF documents into a single downloadable .ZIP file locally in browser memory.',
			license: 'MIT',
			url: 'https://www.npmjs.com/package/fflate'
		},
		{
			name: 'SvelteKit & Svelte 5',
			role: 'Application Framework',
			description:
				'Provides fine-grained reactivity with Runes and static site prerendering so the entire application deploys cleanly as a client-side SPA.',
			license: 'MIT',
			url: 'https://svelte.dev'
		},
		{
			name: 'Tailwind CSS',
			role: 'UI Styling',
			description:
				'Utility-first CSS framework powering the clean, responsive interface and layout components.',
			license: 'MIT',
			url: 'https://tailwindcss.com'
		}
	];
</script>

<div class="mx-auto w-full max-w-4xl px-4 py-10">
	<header class="mb-8">
		<h1 class="text-3xl font-bold tracking-tight text-slate-900">About PDF Toolkit</h1>
		<p class="mt-2 text-base text-slate-600">
			A fast, privacy-first PDF and image-to-PDF workbench built to run entirely inside your web
			browser.
		</p>
	</header>

	<section class="mb-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
		<h2 class="text-lg font-semibold text-slate-900">How It Works &amp; Key Features</h2>
		<p class="mt-2 text-sm leading-relaxed text-slate-600">
			Sensitive documents such as contracts, IDs, or statements should never be uploaded to unknown
			servers. <strong>PDF Toolkit</strong> processes every page locally on your device using
			<strong>Web Workers</strong> and client-side JavaScript libraries—your files never leave your
			browser memory.
		</p>

		<div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
			<div class="rounded-lg border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">100% Private &amp; Zero Uploads</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					The PDF.js worker is self-hosted in <code>static/</code> and resolves relative to your
					app base path, so thumbnails, previews, image conversion, merging, and splitting work
					without external servers.
				</p>
			</div>

			<div class="rounded-lg border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">Non-Blocking Web Worker Engine</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Heavy PDF assembly, enhancements, and ZIP packaging run in a background Web Worker with
					cooperative export cancellation—keeping the interface responsive and your files intact.
				</p>
			</div>

			<div class="rounded-lg border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">Advanced Page Organization</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Drag to reorder, duplicate pages, insert blank separator pages, reverse order, sort by
					filename, rotate individually or in bulk, select Odd/Even/Invert/Shift+Click ranges, zoom
					any page up to 1400px, and step through 25 levels of Undo/Redo.
				</p>
			</div>

			<div class="rounded-lg border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">Flexible Split &amp; Export</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Extract selected pages as a PDF, burst every page into individual files, split every N
					pages, or use custom ranges with quick Odd, Even, and Half &amp; Half presets bundled into
					a single ZIP archive.
				</p>
			</div>

			<div class="rounded-lg border border-slate-100 bg-slate-50/80 p-4 sm:col-span-2">
				<h3 class="text-sm font-semibold text-slate-900">
					Enhancements &amp; Smart Image Conversion
				</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Add rotation-aware <strong>page numbers</strong>, customizable text
					<strong>watermarks</strong>, and <strong>PDF metadata</strong> on export. For images
					(JPG, PNG, WebP, AVIF, GIF, BMP), choose A4, Letter, or Fit-to-Image sizing, orientation,
					margins, Contain/Cover fit, optional <strong>Grayscale (B&amp;W)</strong>, and quality
					presets (Original, Compact 1600px, or Small/Email 1200px) with automatic EXIF orientation
					fixes.
				</p>
			</div>
		</div>
	</section>

	<section class="mb-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
		<h2 class="text-lg font-semibold text-slate-900">Open-Source Credits &amp; Dependencies</h2>
		<p class="mt-1 text-sm text-slate-600">
			This project is made possible by the following open-source libraries created by the developer
			community:
		</p>

		<div class="mt-5 divide-y divide-slate-100">
			{#each dependencies as dep (dep.name)}
				<div class="py-4 first:pt-0 last:pb-0">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<a
								href={dep.url}
								target="_blank"
								rel="noopener noreferrer"
								class="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
							>
								{dep.name}
							</a>
							<span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
								{dep.role}
							</span>
						</div>
						<span class="text-xs text-slate-400">License: {dep.license}</span>
					</div>
					<p class="mt-1.5 text-sm leading-relaxed text-slate-600">
						{dep.description}
					</p>
				</div>
			{/each}
		</div>
	</section>

	<section class="mb-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
		<h2 class="text-lg font-semibold text-slate-900">About Me</h2>

		<div class="mt-4 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
			<div
				class="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm"
			>
				<img src={developer.avatarUrl} alt="developer" class="h-full w-full object-cover" />
			</div>

			<div class="flex-1 text-center sm:text-left">
				<p class="text-sm leading-relaxed text-slate-600">
					{developer.description}
				</p>
				<p class="mt-3 text-xs font-medium text-slate-500">
					{developer.ctaText}
				</p>
				<div class="mt-2.5 flex flex-wrap justify-center gap-2.5 sm:justify-start">
					<a
						href={developer.websiteUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-slate-800"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-4 w-4"
							aria-hidden="true"
						>
							<circle cx="12" cy="12" r="10" />
							<path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
							<path d="M2 12h20" />
						</svg>
						<span>Visit My Links</span>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-3.5 w-3.5 opacity-75"
							aria-hidden="true"
						>
							<path d="M15 3h6v6" />
							<path d="M10 14 21 3" />
							<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
						</svg>
					</a>
				</div>
			</div>
		</div>
	</section>

	<div>
		<a
			href={resolve('/')}
			class="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
		>
			<span>← Back to Toolkit</span>
		</a>
	</div>
</div>
