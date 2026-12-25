import {NextResponse} from 'next/server';
import {fetchPublicGoldChannels} from '@/lib/telegram-channels';

export async function GET() {
  const channels = await fetchPublicGoldChannels();
  return NextResponse.json({
    ok: true,
    channels,
    informalForexFound: false,
    note: 'TotalEnergies, Caltex, Tela, and PTT regular fuel follow the shared MoC ceiling price in Cambodia.',
  });
}
