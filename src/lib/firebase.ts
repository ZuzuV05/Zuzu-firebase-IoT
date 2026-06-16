import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: "AIzaSyDJB7DCB0xJVDq1YrUKYy_GDCLOetTDNd0",
  authDomain: "fir-iot-zuzu.firebaseapp.com",
  databaseURL: "https://fir-iot-zuzu-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "fir-iot-zuzu",
  storageBucket: "fir-iot-zuzu.firebasestorage.app",
  messagingSenderId: "433647929115",
  appId: "1:433647929115:web:9a5644b8cbd88ebf5b75be"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
