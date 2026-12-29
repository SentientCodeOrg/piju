/**
 * What each screen reads.
 *
 * ⚠️ TWO KINDS OF EXPORT, AND THE DIFFERENCE IS WHICH CLIENT CAN USE IT.
 * `home(db, today)` and its kind are a query plus a shaping, and the query
 * needs the phone's local SQLite. `shapeHome(cards, today)` and its kind are
 * the shaping alone — the product's rules about what a screen says — and take
 * rows from anywhere, which is how the web reaches them with data out of
 * Postgres. Neither imports React or a native module, so both stay checkable
 * headless. See piju:dev-docs/2026-09-05-pijuapp-react-frontend.md §16.
 */

export * from './cards';
export * from './mine';
export * from './home';
export * from './boards';
export * from './drawer';
export * from './focus';
export * from './search';
export * from './sync';
export * from './notes';
export * from './activity';
export * from './presence';
export * from './dayFocus';
export * from './flags';
