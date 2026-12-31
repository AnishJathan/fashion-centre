
// import { registerRootComponent } from "expo";
// import { getMessaging, setBackgroundMessageHandler } from "@react-native-firebase/messaging";
// import App from "./App";

// // Register the Firebase background message handler
// // before the React Native app starts.
// setBackgroundMessageHandler(getMessaging(), async remoteMessage => {
//   // Firebase handles notification payload display in the background.
//   // Additional data-only message handling can be added later.
// });

// registerRootComponent(App);
import { registerRootComponent } from "expo";
import App from "./App";
import { prepareTryOnResultCache } from "./src/photo/tryOnResultCacheNative";

void prepareTryOnResultCache();

try {
  // Loaded inside try/catch so a Firebase problem can never block the app from opening.
  const messaging = require("@react-native-firebase/messaging");
  messaging.setBackgroundMessageHandler(
    messaging.getMessaging(),
    async () => {},
  );
} catch (error) {
  console.warn("Firebase background handler failed:", error);
}

registerRootComponent(App);
