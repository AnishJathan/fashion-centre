const { withAppDelegate } = require("expo/config-plugins");

// RNFirebase 21 misses Expo's scene-based Swift delegate. Messaging needs
// the default Firebase app before the JavaScript entry point runs.
module.exports = function withFirebaseStartup(config) {
  return withAppDelegate(config, (mod) => {
    const delegate = mod.modResults;
    if (delegate.contents.includes("FirebaseApp.configure()")) return mod;

    const launch = /didFinishLaunchingWithOptions[^)]*\)\s*->\s*Bool\s*\{/;
    if (delegate.language !== "swift" || !launch.test(delegate.contents)) {
      throw new Error("Check Firebase initialization in the new iOS AppDelegate template.");
    }
    if (!delegate.contents.includes("import FirebaseCore")) {
      delegate.contents = "import FirebaseCore\n" + delegate.contents;
    }
    delegate.contents = delegate.contents.replace(
      launch,
      "$&\n    if FirebaseApp.app() == nil { FirebaseApp.configure() }",
    );
    return mod;
  });
};
