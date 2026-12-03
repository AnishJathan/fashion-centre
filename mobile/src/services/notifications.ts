
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { apiFetch } from '../core/api';

const PUSH_TOKEN_KEY = 'fc.notifications.device.v1';

// Display notifications when the app is open.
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
    const requestedPermission = await Notifications.requestPermissionsAsync();
    finalStatus = requestedPermission.status;
  }

  if (finalStatus !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;

  if (!projectId) {
    throw new Error('Expo EAS project ID is missing.');
  }

  const tokenResponse = await Notifications.getExpoPushTokenAsync({
    projectId,
  });

  const expoPushToken = tokenResponse.data;

  // Save locally first so the token can be managed later.
  await AsyncStorage.setItem(PUSH_TOKEN_KEY, expoPushToken);

  try {
    const response = await apiFetch('/api/notifications/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        expoPushToken,
        platform: Platform.OS,
      }),
    });

    if (!response.ok) {
      throw new Error('Could not register this device for notifications.');
    }
  } catch (error) {
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
    throw error;
  }

  return expoPushToken;
}

export async function unregisterPushNotifications(
  expoPushToken: string
): Promise<void> {
  const response = await apiFetch('/api/notifications/unregister', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      expoPushToken,
      platform: Platform.OS,
    }),
  });

  if (!response.ok) {
    throw new Error('Could not unregister this device.');
  }

  await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
}

export async function unregisterStoredPushNotifications(): Promise<void> {
  const expoPushToken = await getStoredPushToken();

  if (!expoPushToken) {
    return;
  }

  await unregisterPushNotifications(expoPushToken);
}
