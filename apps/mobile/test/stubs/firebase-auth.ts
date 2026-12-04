export const getAuth = () => ({
  currentUser: {uid: 'test-uid', getIdToken: async () => 'test-token'},
});
