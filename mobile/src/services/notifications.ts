import {
  getMessaging,
  getToken,
  subscribeToTopic,
  unsubscribeFromTopic,
  onMessage,
  onTokenRefresh,
} from '@react-native-firebase/messaging';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const PUSH_TOKEN_KEY = 'fc.notifications.fcm.v1';
const MARKETING_TOPIC = 'marketing';

// Firebase is only touched when needed, never while the app is loading.
function messagingInstance() {
  return getMessaging();
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function getStoredPushToken(): Promise<string | null> {
  return AsyncStorage.getItem(PUSH_TOKEN_KEY);
}

const PERMISSION_PROMPTED_KEY = 'fc.notifications.permissionPrompted.v1';

export async function initializePushNotifications(): Promise<void> {
  const permission = await Notifications.getPermissionsAsync();

  // If permission was already granted, register this device.
  if (permission.status === 'granted') {
    await registerForPushNotifications();
    return;
  }

  // Do not repeatedly prompt customers who have already been asked.
  const alreadyPrompted = await AsyncStorage.getItem(
    PERMISSION_PROMPTED_KEY
  );

  if (alreadyPrompted === 'true') {
    return;
  }

  // Record the first prompt before displaying it.
  await AsyncStorage.setItem(PERMISSION_PROMPTED_KEY, 'true');

  await registerForPushNotifications();
}

export async function registerForPushNotifications(): Promise<string> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    throw new Error('Push notifications are supported only on mobile devices.');
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Fashion Centre',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#934124',
    });
  }

  const existingPermission = await Notifications.getPermissionsAsync();
  let finalStatus = existingPermission.status;

  if (finalStatus !== 'granted') {
    const requestedPermission =
      await Notifications.requestPermissionsAsync();
    finalStatus = requestedPermission.status;
  }

  if (finalStatus !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const fcmToken = await getToken(messagingInstance());

  if (!fcmToken) {
    throw new Error('Could not generate an FCM device token.');
  }

  try {
    await subscribeToTopic(messagingInstance(), MARKETING_TOPIC);
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, fcmToken);
    return fcmToken;
  } catch (error) {
    try {
      await unsubscribeFromTopic(messagingInstance(), MARKETING_TOPIC);
    } catch {
      // Preserve the original registration error.
    }

    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
    throw error;
  }
}

export async function unregisterPushNotifications(
  _fcmToken: string
): Promise<void> {
  await unsubscribeFromTopic(messagingInstance(), MARKETING_TOPIC);
  await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
}

export async function unregisterStoredPushNotifications(): Promise<void> {
  try {
    await unsubscribeFromTopic(messagingInstance(), MARKETING_TOPIC);
  } catch (error) {
    // Keep the saved token if unsubscribe fails so the failure is visible.
    throw error;
  }

  await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
}

export function listenForForegroundNotifications() {
  try {
    return onMessage(messagingInstance(), async remoteMessage => {
      const title = remoteMessage.notification?.title;
      const body = remoteMessage.notification?.body;

      if (!title && !body) {
        return;
      }

      await Notifications.scheduleNotificationAsync({
        content: {
          title: title ?? 'Fashion Centre',
          body: body ?? '',
          sound: 'default',
        },
        trigger: null,
      });
    });
  } catch (error) {
    console.warn('Could not start foreground notifications:', error);
    return () => {};
  }
}

export function listenForTokenRefresh() {
  try {
    return onTokenRefresh(messagingInstance(), async newToken => {
      try {
        const savedToken = await getStoredPushToken();

        if (!savedToken) return;

        await subscribeToTopic(messagingInstance(), MARKETING_TOPIC);
        await AsyncStorage.setItem(PUSH_TOKEN_KEY, newToken);
      } catch (error) {
        console.warn('Could not refresh the marketing notification token:', error);
      }
    });
  } catch (error) {
    console.warn('Could not start token refresh listener:', error);
    return () => {};
  }
}