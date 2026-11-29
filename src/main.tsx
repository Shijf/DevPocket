import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { PopupTools } from './PopupTools';
import './styles.css';
import { initializeLanguage, useLanguage } from './lib/i18n';

const isPopup = document.body.classList.contains('popup');
if (isPopup) document.body.classList.add('quick-popup');
function LocalizedApp() {
  useLanguage();
  return isPopup ? <PopupTools /> : <App />;
}
void initializeLanguage().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><LocalizedApp /></React.StrictMode>);
});
