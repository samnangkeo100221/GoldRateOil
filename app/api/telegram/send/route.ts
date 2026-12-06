import {NextRequest, NextResponse} from 'next/server';

export async function GET() {
  const configured = Boolean(
    process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN.trim()
  );
  return NextResponse.json({
    configured,
    defaultChatId: process.env.TELEGRAM_CHAT_ID || '',
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    const rawChatId =
      typeof body?.chatId === 'string' && body.chatId.trim()
        ? body.chatId.trim()
        : process.env.TELEGRAM_CHAT_ID || '';

    if (!message || message.length > 4096) {
      return NextResponse.json(
        {
          ok: false,
          error: 'ខ្លឹមសារសារមិនត្រឹមត្រូវ ឬលើសពី 4096 តួអក្សរ។',
        },
        {status: 400}
      );
    }

    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!botToken) {
      return NextResponse.json(
        {
          ok: false,
          needsSecret: true,
          error:
            'មិនទាន់បានកំណត់ TELEGRAM_BOT_TOKEN នៅលើ Server (Secrets Panel) នៅឡើយទេ។',
        },
        {status: 400}
      );
    }

    if (!rawChatId || !/^(@[a-zA-Z0-9_]{4,64}|-?[0-9]{5,20})$/.test(rawChatId)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'សូមបញ្ចូល Telegram Chat ID (ឧ. -100123456789 ឬ 123456789) ឬឈ្មោះ Channel (@channel_name) ឱ្យបានត្រឹមត្រូវ។',
        },
        {status: 400}
      );
    }

    const tgResp = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          chat_id: rawChatId,
          text: message,
          disable_web_page_preview: true,
        }),
      }
    );

    const tgData = await tgResp.json();
    if (!tgResp.ok || !tgData?.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            tgData?.description ||
            'Telegram API បដិសេធការផ្ញើសារ សូមពិនិត្យ Chat ID និងសិទ្ធិរបស់ Bot។',
        },
        {status: 502}
      );
    }

    return NextResponse.json({
      ok: true,
      messageId: tgData?.result?.message_id,
      chatId: rawChatId,
      sentAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: 'មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ Telegram API។',
      },
      {status: 500}
    );
  }
}
