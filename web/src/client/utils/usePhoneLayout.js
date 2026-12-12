import { useEffect, useState } from 'react';
import { PHONE_LAYOUT, isPhoneLayout } from './phoneLayout';

/**
 * Whether the screen uses the phone layout, kept up to date: the component
 * is drawn again when that changes (a window made narrow, a tablet turned).
 *
 * isPhoneLayout() answers once, which is enough inside a click. A component
 * that draws something different on phones needs to hear about changes too,
 * which is what the media query's "change" event is for.
 *
 * @returns {boolean}
 */
export default function usePhoneLayout() {
    const [phone, setPhone] = useState(isPhoneLayout);
    useEffect(() => {
        const query = window.matchMedia(PHONE_LAYOUT);
        const update = () => setPhone(query.matches);
        update();
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);
    return phone;
}
