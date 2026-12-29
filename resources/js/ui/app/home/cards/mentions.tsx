/**
 * Stable web import for the shared "You were mentioned" card body.
 *
 * ⚠️ THE DEFAULT EXPORT IS REBUILT HERE, NOT RE-EXPORTED BY `export *`.
 * `registry.ts`'s `import.meta.glob` reads each card file's `.default`, and
 * `packages/ui` follows this package's own named-export-only convention —
 * so this shim, not the shared file, is what still hands the registry one.
 */
export * from '@piju/ui/components/app/home/cards/MentionsCardBody';
export { MentionsCardBody as default } from '@piju/ui/components/app/home/cards/MentionsCardBody';
