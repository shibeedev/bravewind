import { Networks } from '@stellar/stellar-sdk';
import { getAddress, getNetwork, isConnected, requestAccess, signAuthEntry } from '@stellar/varial-sdk';

/** Where players find the extension. */
export const GET_VARIAL = 'https://chromewebstore.google.com/detail/bcacfldlkkdogcmkkibnjlakofdplcbk';
const DECLINED = -4;

/** Turns a refusal of the extension into an error the pages can show. */
function answer<T extends { error?: { code: number; message: string } }>(result: T): T {
  if (result.error) throw new Error(result.error.code === DECLINED ? 'Cancelled in Varial.' : `Varial: ${result.error.message}`);
  return result;
}

export const hasVarial = async () => (await isConnected()).isConnected;

/** Nothing here may ever ask for a signature that counts anywhere but on the test network. */
async function onTestNetwork() {
  const { networkPassphrase } = answer(await getNetwork());
  if (networkPassphrase !== Networks.TESTNET) throw new Error('Varial is on another network. Switch it to Test Net and try again.');
}

/** Asks the player to show this page the account in use. */
export async function varialAddress(): Promise<string> {
  const { address } = answer(await requestAccess());
  await onTestNetwork();
  return address;
}

/** Asks the player to allow one single contract call. An unlocked Varial opens no other window for it. */
export async function allowInVarial(entry: string, address: string) {
  const mine = (other: string) => {
    if (other !== address) throw new Error(`Varial shows another account now. Switch it back to ${address.slice(0, 4)}…${address.slice(-4)}, or sign out here.`);
  };
  // Varial names no account while it is locked. It is unlocked in the window that signs.
  const shown = answer(await getAddress()).address;
  if (shown) mine(shown);
  await onTestNetwork();
  const { signedAuthEntry, signerAddress } = answer(await signAuthEntry(entry, { address, networkPassphrase: Networks.TESTNET }));
  if (!signedAuthEntry) throw new Error('Cancelled in Varial.');
  mine(signerAddress);
  return { signedAuthEntry, signerAddress };
}
