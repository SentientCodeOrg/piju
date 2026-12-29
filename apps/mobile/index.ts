import { registerRootComponent } from 'expo';

// ⚠️ FIRST: every write mints its token from `crypto` (see the file).
import './src/session/cryptoGlobal';

// ⚠️ BEFORE `App`, AT MODULE LOAD — `TaskManager.defineTask` inside must run
// before any render, or a headless background launch (which mounts no
// component) would find no task defined at all.
import './src/session/backgroundTask';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
