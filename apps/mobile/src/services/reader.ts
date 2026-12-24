import { NativeModules } from 'react-native';
import { joinRows, type ReadLine } from '@fb/shared-types';

/** v2 P11e — reading a list photo on the phone (android ReaderModule.kt). An older build without the module cannot read. */
interface Native {
  read: (uri: string) => Promise<ReadLine[]>;
}
const native = NativeModules.FbReader as Native | undefined;

/** The list as text; NONE = nothing readable on it, WAIT = the phone is still fetching the reader. */
export async function readList(uri: string): Promise<{ text: string } | 'NONE' | 'WAIT'> {
  if (!native) return 'NONE';
  try {
    const lines = await Promise.race([native.read(uri), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 20_000))]);
    const text = joinRows(lines);
    return text ? { text } : 'NONE';
  } catch (e) {
    return (e as { code?: string }).code === 'WAIT' ? 'WAIT' : 'NONE';
  }
}
