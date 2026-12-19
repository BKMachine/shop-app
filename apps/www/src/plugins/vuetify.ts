import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';

import { createVuetify } from 'vuetify';

const THEME_STORAGE_KEY = 'shop-app-theme';

function getDefaultTheme() {
  if (typeof window === 'undefined') return 'light';

  return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
}

// https://vuetifyjs.com/en/introduction/why-vuetify/#feature-guides
export default createVuetify({
  theme: {
    defaultTheme: getDefaultTheme(),
    themes: {
      light: {
        colors: {
          background: '#fffdf8',
          surface: '#fffdf8',
          primary: '#1867c0',
          secondary: '#598392',
          accent: '#7b1fa2',
          // Darker than the Vuetify defaults so white text on them, and warning text on the cream
          // background, meet the 4.5:1 contrast minimum (5.1:1 and 4.9:1).
          success: '#2e7d32',
          warning: '#b45309',
          rateLow: '#d44d4d',
          rateWarn: '#FB8C00',
          rateOk: '#4CAF50',
          rateGood: '#2196F3',
          rateTurbo: '#c084fc',
          // Text-safe purple: #c084fc on the cream background is 2.6:1.
          rateTurboText: '#7c3aed',
          dueOverdue: '#e53935',
          dueSevere: '#b71c1c',
        },
      },
      dark: {
        colors: {
          background: '#11161b',
          surface: '#1a232b',
          primary: '#8ecae6',
          secondary: '#4f6d7a',
          accent: '#ce93d8',
          // Light green with dark text on it (7.7:1); Vuetify would pick white (2.2:1).
          success: '#66bb6a',
          'on-success': '#11161b',
          rateLow: '#ef9a9a',
          rateWarn: '#ffb74d',
          rateOk: '#81c784',
          rateGood: '#64b5f6',
          rateTurbo: '#d8b4fe',
          rateTurboText: '#d8b4fe',
          dueOverdue: '#ef9a9a',
          dueSevere: '#ff5252',
        },
      },
    },
  },
});
