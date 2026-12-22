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
  // Softer corners on every card (8px, the same as the page tab bar) than Vuetify's 4px.
  defaults: {
    VCard: { rounded: 'lg' },
  },
  theme: {
    defaultTheme: getDefaultTheme(),
    themes: {
      light: {
        colors: {
          // A shade darker than surface, so cards stand out from the page without needing borders.
          background: '#f4f1ea',
          surface: '#fffdf8',
          primary: '#1867c0',
          secondary: '#598392',
          accent: '#7b1fa2',
          // The palette green the Save buttons have always used.
          success: '#4caf50',
          // Darker than the Vuetify default so warning text on the cream background meets the
          // 4.5:1 contrast minimum (4.9:1).
          warning: '#b45309',
          // In Process job status: golden yellow, not the darker warning orange.
          inProcess: '#ca8a04',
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
          // Switch thumbs. Vuetify's own dark value is a lavender (#ccbfd6).
          'surface-bright': '#dfe5ea',
          primary: '#8ecae6',
          secondary: '#4f6d7a',
          accent: '#ce93d8',
          success: '#4caf50',
          inProcess: '#facc15',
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
