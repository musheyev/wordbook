import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { openSignupDialog } from '../utils/signupDialog';

// /signup — there's no sign-up page any more: the Sign up buttons open a
// popup in place (components/SignupDialog.js). This route keeps old and saved
// /signup links working: it goes to the home page and opens the popup there.
// (A signed-in visitor gets the home page only: App.js closes the popup and
// never draws it while signed in.)
export default function SignupPage() {
    const navigate = useNavigate();
    useEffect(() => {
        openSignupDialog();
        navigate('/', { replace: true });
    }, [navigate]);
    return null;
}
