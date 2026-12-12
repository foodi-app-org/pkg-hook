import pkg from '../package.json'

/** Versión publicada del paquete. En su propio módulo para que index.ts sea un barrel puro (optimizePackageImports). */
export const version = pkg.version
