/// <reference types="vite/client" />

interface ImportMetaEnv {
	readonly VITE_HANDSHAKE_ORIGIN?: string;
	readonly VITE_DEV_ACCOUNTS?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
