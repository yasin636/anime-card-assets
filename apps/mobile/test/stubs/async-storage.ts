// In-memory AsyncStorage stub; __store exposed for test assertions/seeding.
const store = new Map<string, string>();
export const __store = store;
const AsyncStorage = {
  getItem: async (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: async (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: async (k: string) => {
    store.delete(k);
  },
};
export default AsyncStorage;
