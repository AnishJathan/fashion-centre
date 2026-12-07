
import { registerRootComponent } from "expo";
import { getMessaging, setBackgroundMessageHandler } from "@react-native-firebase/messaging";
import App from "./App";

// Register the Firebase background message handler
// before the React Native app starts.
setBackgroundMessageHandler(getMessaging(), async remoteMessage => {
  // Firebase handles notification payload display in the background.
  // Additional data-only message handling can be added later.
});

registerRootComponent(App);
