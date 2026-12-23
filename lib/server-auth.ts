import {NextRequest} from 'next/server';
import firebaseConfig from '@/firebase-applet-config.json';

export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'samnangkeo100221@gmail.com',
  'documentmy001@gmail.com',
] as const;

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return (BOOTSTRAPPED_ADMIN_EMAILS as readonly string[]).includes(
    email.trim().toLowerCase()
  );
}

export interface VerifiedOwnerResult {
  ok: boolean;
  uid?: string;
  email?: string;
  error?: string;
  status: number;
}

interface LookupUser {
  localId?: string;
  email?: string;
  emailVerified?: boolean;
}

export async function verifyOwnerRequest(
  req: NextRequest
): Promise<VerifiedOwnerResult> {
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match ? match[1].trim() : '';

  if (!idToken) {
    return {
      ok: false,
      status: 401,
      error: 'សូមចូលគណនី Google ម្ចាស់កម្មវិធី (Owner) ជាមុនសិន។',
    };
  }

  try {
    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
        cache: 'no-store',
      }
    );

    if (!lookupResp.ok) {
      return {
        ok: false,
        status: 401,
        error: 'Session បានផុតកំណត់ ឬមិនត្រឹមត្រូវ។ សូមចូលគណនី Google ម្ដងទៀត។',
      };
    }

    const lookupData = (await lookupResp.json()) as {users?: LookupUser[]};
    const user = lookupData?.users?.[0];

    if (!user?.localId || !user?.email || !user.emailVerified) {
      return {
        ok: false,
        status: 403,
        error: 'គណនី Google របស់អ្នកមិនទាន់បានផ្ទៀងផ្ទាត់អ៊ីមែល (email_verified) ទេ។',
      };
    }

    if (isBootstrappedAdminEmail(user.email)) {
      return {
        ok: true,
        status: 200,
        uid: user.localId,
        email: user.email,
      };
    }

    // Fallback: verify viewer_grants/{uid} using the caller's own Firebase ID token
    const grantUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/viewer_grants/${encodeURIComponent(user.localId)}`;

    const grantResp = await fetch(grantUrl, {
      headers: {Authorization: `Bearer ${idToken}`},
      cache: 'no-store',
    });

    if (grantResp.ok) {
      const docJson = (await grantResp.json()) as {
        fields?: {
          role?: {stringValue?: string};
          status?: {stringValue?: string};
        };
      };
      const role = docJson?.fields?.role?.stringValue;
      const status = docJson?.fields?.status?.stringValue;
      if (role === 'owner' && status === 'active') {
        return {
          ok: true,
          status: 200,
          uid: user.localId,
          email: user.email,
        };
      }
    }

    return {
      ok: false,
      status: 403,
      error: `គណនី (${user.email}) មិនមានសិទ្ធិជាម្ចាស់ (Owner) ទេ។`,
    };
  } catch {
    return {
      ok: false,
      status: 500,
      error: 'មិនអាចផ្ទៀងផ្ទាត់សិទ្ធិ Firebase Auth បានទេ។',
    };
  }
}
