import { useState } from 'react';
import { Sun, Moon } from 'lucide-react';
export function ThemeButton() {
  const [light, setLight] = useState(document.documentElement.dataset.theme === 'light');
  function toggle() {
    const next = light ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle('dark', next === 'dark');
    localStorage.setItem('ps-theme', next); setLight(!light);
  }
  const label = light ? 'Use dark mode' : 'Use light mode';
  return <button onClick={toggle} title={label} aria-label={label} className="theme-toggle">{light ? <Moon size={18}/> : <Sun size={18}/>}</button>;
}
