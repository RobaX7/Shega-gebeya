import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export default function ScrollToTop() {
  const location = useLocation();

  useEffect(() => {
    // 'location.key' is unique for every navigation, 
    // so it triggers even if you only change the search query (?category=...)
    window.scrollTo(0, 0);
  }, [location.key]);

  return null;
}
