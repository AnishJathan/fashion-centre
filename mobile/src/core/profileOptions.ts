export const profileHelp = [
  { question: 'Where can I track an order or request a return?', answer: 'For a Shopify purchase, use the confirmation email from the store to track delivery or contact the merchant about a return. Demo orders are available in your local order history.' },
  { question: 'How do I change my delivery address or payment method?', answer: 'Choose the basket for the store you want to buy from. Enter your address and payment details at that store’s checkout. Each merchant sets delivery fees and payment options. Contact the store to change an order you have already placed.' },
  { question: 'Who can access my try-on photo?', answer: 'Your saved photo belongs to your signed-in account. You can remove or replace it in Profile. When you confirm a generation, Fashion Centre sends the photo and selected garment to Pruna to create the result.' },
  { question: 'Which information stays on this device?', answer: 'Your bag, demo orders, followed stores, browsing history and shopping preferences are kept on this device. You can export shopping records as a backup. Your account name and saved try-on photo are managed separately.' },
  { question: 'About Fashion Centre', answer: 'Fashion Centre brings independent stores into one marketplace. Explore their collections, try on pieces with a photo, and check out separately with each merchant.' },
] as const;

type AccountRequest = (path: string, options: RequestInit) => Promise<Response>;
export const privacyPolicyPath = '/privacy';
export const accountDeletionPath = '/delete-account';
export const appleAccessHelp = 'https://support.apple.com/102571';
export const accountDeletionNotice = 'This permanently removes your Fashion Centre account, saved photo and try-on records and signs you out on all devices.';

function accountChangeError(response: Response, fallback: string): Error {
  return new Error(response.status === 401 || response.status === 409
    ? 'Your account changed or is busy. Reopen Profile and try again.'
    : fallback);
}

export async function saveProfileName(request: AccountRequest, accountId: string, value: string) {
  const firstName = value.trim();
  if (!firstName || firstName.length > 80) throw new Error('Enter a name between 1 and 80 characters.');
  const response = await request('/api/auth/me', {method: 'POST', credentials: 'include',
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify({accountId, firstName})});
  if (!response.ok) throw new Error(response.status === 401 || response.status === 409 ? 'Your account changed. Reopen Profile to continue.' : 'Could not save your name. Try again.');
  return firstName;
}

export async function removeSavedPhoto(request: AccountRequest, accountId: string) {
  const response = await removeAccountData(request, '/api/users/me/photo', accountId);
  if (response.status !== 204) throw accountChangeError(response, 'Could not delete your saved photo. Try again.');
}

export async function requestAccountDeletion(request: AccountRequest, accountId: string): Promise<'manual' | 'scheduled' | 'none'> {
  const response = await removeAccountData(request, '/api/auth/me', accountId);
  if (response.status !== 202) throw accountChangeError(response, 'Could not request deletion. Check your account before retrying.');
  const report = await response.json().catch(() => null);
  return report?.appleRevocation === 'manual' || report?.appleRevocation === 'scheduled'
    ? report.appleRevocation : 'none';
}

function removeAccountData(request: AccountRequest, path: string, accountId: string) {
  return request(path, {
    method: 'DELETE',
    credentials: 'include',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({accountId}),
  });
}
