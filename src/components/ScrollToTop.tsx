import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { scrollToTop } from '@/lib/scroll';

export default function ScrollToTop() {
  const location = useLocation();

  useEffect(() => {
    // 'location.key' is unique for every navigation,
    // so it triggers even if you only change the search query (?category=...)
    scrollToTop();
  }, [location.key]);

  return null;
}
