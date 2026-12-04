const { expo } = require('./app.json');
const { withCloudStreamHost } = require('./plugins/cloudstream-host/withCloudStreamHost');
module.exports = {
 ...expo,
 android: {...expo.android, googleServicesFile:'./google-services.json'},
 plugins: [
  ['expo-video',{supportsBackgroundPlayback:false,supportsPictureInPicture:true}],
  'expo-font',
  ['expo-screen-orientation',{initialOrientation:'PORTRAIT_UP'}],
  ['expo-secure-store',{configureAndroidBackup:true}],
  '@react-native-firebase/app',
  '@react-native-google-signin/google-signin',
  ['expo-build-properties',{ios:{useFrameworks:'static'},android:{kotlinVersion:'2.2.20'}}],
  ['expo-image-picker',{photosPermission:'Choose profile and Feed photos for AniGooD.',cameraPermission:false,microphonePermission:false}],
  ['./plugins/cloudstream-host/withCloudStreamHost',{}],
  ['./plugins/fix-duplicate-protobuf/withFixDuplicateProtobuf',{}],
 ],
};
