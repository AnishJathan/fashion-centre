
export default ({ config }) => ({
  ...config,

  ios: {
    ...config.ios,
    googleServicesFile:
      process.env.GOOGLE_SERVICES_IOS ||
      process.env.GOOGLE_SERVICES_INFO_PLIST ||
      process.env.GOOGLE_SERVICE_INFO_PLIST ||
      config.ios.googleServicesFile,
  },

  android: {
    ...config.android,
    googleServicesFile:
      process.env.GOOGLE_SERVICES_ANDROID ||
      config.android.googleServicesFile,
  },
});
