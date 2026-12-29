// Play upload signing. The generated android/app/build.gradle ships
// `buildTypes.release { signingConfig signingConfigs.debug }` — every release
// build would be signed with the debug key, which Play refuses on upload
// (and which is not a key anyone has held onto anyway). This plugin gives
// `release` its own signingConfig, read from Gradle properties named
// PIJU_UPLOAD_STORE_FILE / PIJU_UPLOAD_STORE_PASSWORD / PIJU_UPLOAD_KEY_ALIAS /
// PIJU_UPLOAD_KEY_PASSWORD — set in ~/.gradle/gradle.properties, or passed
// with -P on the command line. Never in the repo.
//
// ⚠️ MISSING PROPERTIES FAIL THE BUILD, THEY DO NOT FALL BACK TO DEBUG. A
// release/bundleRelease task that quietly signed with signingConfigs.debug
// would produce something that runs, installs, and cannot be uploaded to
// Play (and should not be) — a defect discovered at the worst possible
// moment. So the release signingConfig only exists in Gradle when every
// property is present, and gradle.properties.
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_PROPERTIES = [
  'PIJU_UPLOAD_STORE_FILE',
  'PIJU_UPLOAD_STORE_PASSWORD',
  'PIJU_UPLOAD_KEY_ALIAS',
  'PIJU_UPLOAD_KEY_PASSWORD',
];

const SIGNING_CONFIGS_DEBUG = `    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }`;

// ⚠️ `piju_missingUploadSigningProperties()` TREATS AN EMPTY STRING AS
// MISSING, NOT JUST AN ABSENT KEY. `-PPIJU_UPLOAD_STORE_FILE=` is a property
// that `hasProperty()` answers true for; without the blank check, that would
// have defined `signingConfigs.release` with an empty `storeFile`, which
// fails at packaging time with a bare "keystore not found" rather than this
// plugin's own clear message.
const SIGNING_CONFIGS_WITH_RELEASE = `    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
        // PiJu: apps/mobile/plugins/with-android-release-signing.js
        if (piju_missingUploadSigningProperties().isEmpty()) {
            release {
                storeFile file(PIJU_UPLOAD_STORE_FILE)
                storePassword PIJU_UPLOAD_STORE_PASSWORD
                keyAlias PIJU_UPLOAD_KEY_ALIAS
                keyPassword PIJU_UPLOAD_KEY_PASSWORD
            }
        }
    }`;

const RELEASE_BUILD_TYPE_DEBUG_SIGNING = `        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug`;

const RELEASE_BUILD_TYPE_RELEASE_SIGNING = `        release {
            // PiJu: signed with the upload key when one is configured — see
            // with-android-release-signing.js. Never the debug key.
            signingConfig signingConfigs.findByName('release') ?: signingConfigs.debug`;

// The clear failure the docblock above promises. Gradle configures every
// variant whether or not it is being built, so buildTypes.release still
// needs SOME non-null signingConfig at configuration time — hence the
// `?: signingConfigs.debug` above — but a task that would actually PRODUCE or
// INSTALL a release artifact refuses to run at all without every property,
// rather than silently shipping one signed with the debug key.
//
// ⚠️ `gradle.taskGraph.whenReady`, NOT `afterEvaluate { tasks.matching(...)
// .configureEach { doFirst {...} } }`. The first cut hung the check on
// `assembleRelease`/`bundleRelease`'s OWN `doFirst` — but those are lifecycle
// tasks with no action of their own; Gradle runs every task THEY DEPEND ON
// first, so `packageRelease`/`signReleaseBundle`/`mergeReleaseResources` had
// already produced and signed (with the debug key, silently) an artifact
// before that `doFirst` ever ran. Worse, `installRelease` and
// `packageRelease`/`signReleaseBundle` run WITHOUT ever going through
// `assembleRelease`/`bundleRelease` at all, so the old guard never saw them.
// `taskGraph.whenReady` fires once the WHOLE graph for this invocation is
// known, before any task in it executes — so it catches every entry point,
// including a bare `packageRelease` or `installRelease`.
//
// ⚠️ MATCHED BY PROJECT PATH AND NAME, NOT BY LIFECYCLE TASK NAME. AGP's own
// release-only tasks (`validateSigningRelease`, `packageRelease`,
// `signReleaseBundle`, `mergeReleaseResources`, `assembleRelease`,
// `bundleRelease`, `installRelease`, …) all live under `:app:` and all carry
// `Release` in their name; matching on that shape rather than an exact list
// survives an AGP upgrade renaming or adding one. A Debug invocation's task
// graph contains none of them, so `assembleDebug` is untouched — verified
// with a `--dry-run`.
const RELEASE_SIGNING_GUARD = `
// PiJu: apps/mobile/plugins/with-android-release-signing.js
def piju_missingUploadSigningProperties() {
    return [${RELEASE_PROPERTIES.map((name) => `'${name}'`).join(', ')}].findAll { name ->
        !project.hasProperty(name) || project.property(name).toString().trim().isEmpty()
    }
}

gradle.taskGraph.whenReady { graph ->
    def touchesAppRelease = graph.allTasks.any { t -> t.path.startsWith(':app:') && t.name.contains('Release') }

    if (!touchesAppRelease) {
        return
    }

    def missing = piju_missingUploadSigningProperties()

    if (!missing.isEmpty()) {
        throw new GradleException(
            "Release signing is not configured: missing " + missing.join(', ') +
            " in ~/.gradle/gradle.properties (or -P on the command line). " +
            "See docs/handbook/workflow/phone-builds.md."
        )
    }
}
`;

function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;

    if (contents.includes('with-android-release-signing.js')) {
      return cfg;
    }

    if (!contents.includes(SIGNING_CONFIGS_DEBUG)) {
      throw new Error('with-android-release-signing: signingConfigs block not found in app/build.gradle — template changed?');
    }
    contents = contents.replace(SIGNING_CONFIGS_DEBUG, SIGNING_CONFIGS_WITH_RELEASE);

    if (!contents.includes(RELEASE_BUILD_TYPE_DEBUG_SIGNING)) {
      throw new Error('with-android-release-signing: buildTypes.release block not found in app/build.gradle — template changed?');
    }
    contents = contents.replace(RELEASE_BUILD_TYPE_DEBUG_SIGNING, RELEASE_BUILD_TYPE_RELEASE_SIGNING);

    cfg.modResults.contents = contents + RELEASE_SIGNING_GUARD;

    return cfg;
  });
}

module.exports = withAndroidReleaseSigning;
