/**
 * The files the import reads: Prism 10 (.prism), Prism 6 and later (.pzfx) and the older binary format (.pzf). Kept apart from the readers
 * (prismImport.ts) so the app's file picker can name them without loading the readers, which load only when a file is opened.
 */
export const PRISM_EXTENSIONS = ['.prism', '.pzfx', '.pzf'] as const;
/** For the file picker. */
export const PRISM_ACCEPT = PRISM_EXTENSIONS.join(',');
