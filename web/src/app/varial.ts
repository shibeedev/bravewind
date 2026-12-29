import { Networks } from '@stellar/stellar-sdk';
import { getAddress, getNetwork, isConnected, requestAccess, signAuthEntry } from '@stellar/varial-sdk';

/** Where players find the extension. Firefox still lists it under its former name. */
export const GET_VARIAL = navigator.userAgent.includes('Firefox')
  ? 'https://addons.mozilla.org/firefox/addon/freighter/'
  : 'https://chromewebstore.google.com/detail/bcacfldlkkdogcmkkibnjlakofdplcbk';
const DECLINED = -4;

/** Varial does not have the account that plays here. The message is the one it has. */
export class OtherAccount extends Error {}

/** Turns a refusal of the extension into an error the pages can show. */
function answer<T extends { error?: { code: number; message: string } }>(result: T): T {
  if (result.error) throw new Error(result.error.code === DECLINED ? 'Cancelled in Varial.' : `Varial: ${result.error.message}`);
  return result;
}

export const hasVarial = async () => (await isConnected()).isConnected;

/** The name of the network Varial is on, unless it is the test network. The player is not asked for this. */
export async function otherNetwork(): Promise<string | null> {
  const { network, networkPassphrase } = answer(await getNetwork());
  if (networkPassphrase === Networks.TESTNET) return null;
  return networkPassphrase === Networks.PUBLIC ? 'Main Net' : network || 'another network';
}

/** Asks the player to show this page the account in use. */
export const varialAddress = async () => answer(await requestAccess()).address;

/**
 * Asks the player to allow one single contract call. Varial turns to the right account by itself, and
 * an unlocked one opens no other window for it.
 */
export async function allowInVarial(entry: string, address: string) {
  // Nothing here may ever ask for a signature that counts anywhere but on the test network.
  if (await otherNetwork()) throw new Error('Varial has just left the test network. Press the button again.');
  const result = await signAuthEntry(entry, { address, networkPassphrase: Networks.TESTNET });
  const { address: shown } = await getAddress();
  if (shown && shown !== address) throw new OtherAccount(shown);
  const { signedAuthEntry, signerAddress } = answer(result);
  if (!signedAuthEntry || signerAddress !== address) throw new Error('Cancelled in Varial.');
  return { signedAuthEntry, signerAddress };
}
