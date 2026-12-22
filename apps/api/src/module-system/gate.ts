/** May a module run at all? Feature 32 replaces the default with the signed license (spec 0004). */
export interface ModuleGate {
  allows(key: string): boolean;
}

/** Until licensing exists, every known module may run. */
export const allowAllGate: ModuleGate = { allows: () => true };
