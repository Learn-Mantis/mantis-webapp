import AsyncStorage from '@react-native-async-storage/async-storage';

/** Where the login is kept. The web version (auth-storage.web.ts) has fallbacks. */
export const authStorage = AsyncStorage;

/** False when this device can't remember the login after a restart. */
export const remembersLogin = () => true;
