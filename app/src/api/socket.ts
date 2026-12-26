import { io } from 'socket.io-client';
import * as SecureStore from 'expo-secure-store';
import apiClient from './client';

export const connectStaffSocket = () => io(apiClient.defaults.baseURL?.replace(/\/api\/?$/, ''), {
  transports: ['websocket', 'polling'],
  auth: callback => {
    SecureStore.getItemAsync('token').then(token => callback({ token })).catch(() => callback({}));
  }
});
