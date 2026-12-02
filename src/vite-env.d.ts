/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Shared Google Books key, set from the GOOGLE_BOOKS_KEY repository variable at build time. */
  readonly VITE_GOOGLE_BOOKS_KEY?: string;
  /** The commit this was built from ("dev" when built locally). */
  readonly VITE_STACKS_BUILD: string;
}
