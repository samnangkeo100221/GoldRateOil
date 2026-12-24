import {NextRequest, NextResponse} from 'next/server';
import {verifyOwnerRequest} from '@/lib/server-auth';
import {
  BOT_TOKEN_PATTERN,
  CHAT_ID_PATTERN,
  getTelegramPublicStatus,
  recordTelegramSendResult,
  resolveTelegramCredentials,
} from '@/lib/telegram-config';
import {ensureNewsSectionInKhmer} from '@/lib/translate-khmer';

export async function GET() {
  return NextResponse.json(getTelegramPublicStatus());
}

export async function POST(req: NextRequest) {
  const owner = await verifyOwnerRequest(req);
  if (!owner.ok) {
    return NextResponse.json(
      {ok: false, error: owner.error},
      {status: owner.status}
    );
  }

  try {
    const body = await req.json();
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    const rawParseMode =
      body?.parseMode === 'MarkdownV2' || body?.parseMode === 'HTML'
        ? (body.parseMode as 'MarkdownV2' | 'HTML')
        : undefined;
    const plainFallback =
      typeof body?.plainFallback === 'string' && body.plainFallback.trim()
        ? body.plainFallback.trim().slice(0, 4096)
        : '';
    const creds = resolveTelegramCredentials();
    const rawChatId =
      typeof body?.chatId === 'string' && body.chatId.trim()
        ? body.chatId.trim()
        : creds.chatId;

    if (!message || message.length > 4096) {
      return NextResponse.json(
        {
          ok: false,
          error: 'ខ្លឹមសារសារមិនត្រឹមត្រូវ ឬលើសពី 4096 តួអក្សរ។',
        },
        {status: 400}
      );
    }

    const botToken = creds.botToken;
    if (!botToken) {
      return NextResponse.json(
        {
          ok: false,
          needsSecret: true,
          error:
            'មិនទាន់បានកំណត់ TELEGRAM_BOT_TOKEN នៅលើ Server ទេ។ សូមបញ្ចូលក្នុងប្រអប់ «កំណត់ Telegram Bot ងាយស្រួល» ខាងលើ ឬក្នុង Settings > Secrets។',
        },
        {status: 400}
      );
    }

    if (BOT_TOKEN_PATTERN.test(rawChatId)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'អ្នកបានបញ្ចូល Bot Token ក្នុងប្រអប់ Chat ID! សូមដាក់ក្នុងប្រអប់ Bot Token ហើយជ្រើសរើស Chat ID (ឧ. -100123456789 ឬ @channel_name) វិញ។',
        },
        {status: 400}
      );
    }

    if (!rawChatId || !CHAT_ID_PATTERN.test(rawChatId)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'សូមបញ្ចូល Telegram Chat ID (ឧ. -100123456789 ឬ 123456789) ឬឈ្មោះ Channel (@channel_name) ឱ្យបានត្រឹមត្រូវ។',
        },
        {status: 400}
      );
    }

    const sendToTelegram = async (
      text: string,
      parseMode?: 'MarkdownV2' | 'HTML'
    ) => {
      const payload: Record<string, unknown> = {
        chat_id: rawChatId,
        text,
        disable_web_page_preview: true,
      };
      if (parseMode) {
        payload.parse_mode = parseMode;
      }
      const resp = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
        }
      );
      const data = await resp.json();
      return {resp, data};
    };

    const [translatedMessage, translatedFallback] = await Promise.all([
      ensureNewsSectionInKhmer(message, rawParseMode),
      plainFallback ? ensureNewsSectionInKhmer(plainFallback) : Promise.resolve(''),
    ]);

    let {resp: tgResp, data: tgData} = await sendToTelegram(
      translatedMessage,
      rawParseMode
    );
    let usedFallback = false;

    if (
      rawParseMode &&
      (!tgResp.ok || !tgData?.ok) &&
      typeof tgData?.description === 'string' &&
      /can't parse entities/i.test(tgData.description)
    ) {
      usedFallback = true;
      ({resp: tgResp, data: tgData} = await sendToTelegram(
        translatedFallback || translatedMessage
      ));
    }

    if (!tgResp.ok || !tgData?.ok) {
      const errMsg =
        tgData?.description ||
        'Telegram API បដិសេធការផ្ញើសារ សូមពិនិត្យ Chat ID និងសិទ្ធិរបស់ Bot។';
      recordTelegramSendResult(false, errMsg, 0);
      return NextResponse.json(
        {
          ok: false,
          error: errMsg,
        },
        {status: 502}
      );
    }

    recordTelegramSendResult(true, null, 1);

    return NextResponse.json({
      ok: true,
      messageId: tgData?.result?.message_id,
      chatId: rawChatId,
      parseMode: usedFallback ? 'PLAIN_FALLBACK' : rawParseMode || 'PLAIN',
      sentAt: new Date().toISOString(),
    });
  } catch {
    recordTelegramSendResult(false, 'មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ Telegram API។', 0);
    return NextResponse.json(
      {
        ok: false,
        error: 'មានបញ្ហាក្នុងការតភ្ជាប់ទៅកាន់ Telegram API។',
      },
      {status: 500}
    );
  }
}
