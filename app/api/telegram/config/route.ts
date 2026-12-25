import {NextRequest, NextResponse} from 'next/server';
import {verifyOwnerRequest} from '@/lib/server-auth';
import {
  BOT_TOKEN_PATTERN,
  CHAT_ID_PATTERN,
  getTelegramPublicStatus,
  resolveTelegramCredentials,
  setTelegramRuntimeConfig,
} from '@/lib/telegram-config';

async function verifyBotTokenWithTelegram(token: string): Promise<{
  ok: boolean;
  username?: string;
  firstName?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      cache: 'no-store',
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      description?: string;
      result?: {username?: string; first_name?: string};
    };
    if (!resp.ok || !data?.ok || !data.result) {
      return {
        ok: false,
        error:
          data?.description ||
          'Bot Token មិនត្រឹមត្រូវ ឬត្រូវបានបិទដោយ @BotFather។',
      };
    }
    return {
      ok: true,
      username: data.result.username ? `@${data.result.username}` : undefined,
      firstName: data.result.first_name,
    };
  } catch {
    return {
      ok: false,
      error: 'មិនអាចតភ្ជាប់ទៅកាន់ Telegram API (getMe) បានទេ។',
    };
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    ...getTelegramPublicStatus(),
  });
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
    const body = (await req.json()) as {
      botToken?: string;
      chatId?: string;
      serverAutoEnabled?: boolean;
      clearRuntimeToken?: boolean;
      testTokenOnly?: boolean;
      acledaStepKhr?: number;
      forexStepKhr?: number;
      khFuelStepKhr?: number;
      goldStepUsd?: number;
      goldExtremeStepUsd?: number;
      oilStepUsd?: number;
      oilExtremeStepUsd?: number;
      oilExtremePct?: number;
    };

    const incomingToken =
      typeof body?.botToken === 'string' ? body.botToken.trim() : '';
    const incomingChatId =
      typeof body?.chatId === 'string' ? body.chatId.trim() : undefined;

    if (incomingChatId !== undefined && incomingChatId.length > 0) {
      if (BOT_TOKEN_PATTERN.test(incomingChatId)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'អ្នកបានដាក់ Bot Token ចូលក្នុងប្រអប់ Chat ID! សូមដាក់ក្នុងប្រអប់ Bot Token វិញ។',
          },
          {status: 400}
        );
      }
      if (!CHAT_ID_PATTERN.test(incomingChatId)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'ទម្រង់ Chat ID មិនត្រឹមត្រូវ (ឧ. -100123456789, 123456789 ឬ @channel_name)។',
          },
          {status: 400}
        );
      }
    }

    let verifiedUsername: string | null | undefined = undefined;
    if (incomingToken) {
      if (!BOT_TOKEN_PATTERN.test(incomingToken)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'ទម្រង់ Bot Token មិនត្រឹមត្រូវ! Token ពី @BotFather ត្រូវមានទម្រង់ 123456789:ABCdef... ។',
          },
          {status: 400}
        );
      }
      const check = await verifyBotTokenWithTelegram(incomingToken);
      if (!check.ok) {
        return NextResponse.json(
          {ok: false, error: check.error},
          {status: 400}
        );
      }
      verifiedUsername = check.username || check.firstName || null;
      if (body.testTokenOnly) {
        return NextResponse.json({
          ok: true,
          ...getTelegramPublicStatus(),
          botUsername: verifiedUsername,
        });
      }
    } else if (body.testTokenOnly) {
      const existing = resolveTelegramCredentials();
      if (!existing.botToken) {
        return NextResponse.json(
          {
            ok: false,
            error: 'មិនទាន់មាន TELEGRAM_BOT_TOKEN នៅលើ Server ទេ។',
          },
          {status: 400}
        );
      }
      const check = await verifyBotTokenWithTelegram(existing.botToken);
      if (!check.ok) {
        return NextResponse.json(
          {ok: false, error: check.error},
          {status: 400}
        );
      }
      verifiedUsername = check.username || check.firstName || null;
      setTelegramRuntimeConfig({botUsername: verifiedUsername});
      return NextResponse.json({
        ok: true,
        ...getTelegramPublicStatus(),
      });
    }

    setTelegramRuntimeConfig({
      botToken: incomingToken || undefined,
      chatId: incomingChatId,
      botUsername: verifiedUsername,
      serverAutoEnabled:
        typeof body.serverAutoEnabled === 'boolean'
          ? body.serverAutoEnabled
          : undefined,
      clearRuntimeToken: Boolean(body.clearRuntimeToken),
      acledaStepKhr:
        typeof body.acledaStepKhr === 'number' ? body.acledaStepKhr : undefined,
      forexStepKhr:
        typeof body.forexStepKhr === 'number' ? body.forexStepKhr : undefined,
      khFuelStepKhr:
        typeof body.khFuelStepKhr === 'number' ? body.khFuelStepKhr : undefined,
      goldStepUsd:
        typeof body.goldStepUsd === 'number' ? body.goldStepUsd : undefined,
      goldExtremeStepUsd:
        typeof body.goldExtremeStepUsd === 'number'
          ? body.goldExtremeStepUsd
          : undefined,
      oilStepUsd:
        typeof body.oilStepUsd === 'number' ? body.oilStepUsd : undefined,
      oilExtremeStepUsd:
        typeof body.oilExtremeStepUsd === 'number'
          ? body.oilExtremeStepUsd
          : undefined,
      oilExtremePct:
        typeof body.oilExtremePct === 'number' ? body.oilExtremePct : undefined,
    });

    return NextResponse.json({
      ok: true,
      ...getTelegramPublicStatus(),
    });
  } catch {
    return NextResponse.json(
      {ok: false, error: 'មិនអាចរក្សាទុកការកំណត់ Telegram បានទេ។'},
      {status: 500}
    );
  }
}
