/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Address of the match server. Defaults to port 2567 of the same host. */
  readonly VITE_SERVER_URL?: string;
  readonly VITE_FILES: string;
}

interface Window {
  early?: Record<string, Promise<Response>>;
  loading: (part: number) => void;
}
