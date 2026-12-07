
module.exports = ({ config }) => ({
  ...config,

  ios: {
    ...config.ios,
    googleServicesFile:
      process.env.GOOGLE_SERVICES_IOS ||
      config.ios.googleServicesFile,
  },

  android: {
    ...config.android,
    googleServicesFile:
      process.env.GOOGLE_SERVICES_ANDROID ||
      config.android.googleServicesFile,
  },
});
