import {NextRequest, NextResponse} from 'next/server';
import {verifyOwnerRequest} from '@/lib/server-auth';
import {
  BOT_TOKEN_PATTERN,
  resolveTelegramCredentials,
  setTelegramRuntimeConfig,
} from '@/lib/telegram-config';

interface TgChat {
  id: number;
  type: string;
  title?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

interface TgUpdate {
  message?: {chat?: TgChat; text?: string};
  channel_post?: {chat?: TgChat; text?: string};
  my_chat_member?: {chat?: TgChat};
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
    const body = (await req.json().catch(() => ({}))) as {botToken?: string};
    const provided =
      typeof body?.botToken === 'string' ? body.botToken.trim() : '';

    if (provided && !BOT_TOKEN_PATTERN.test(provided)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'ទម្រង់ Bot Token មិនត្រឹមត្រូវ។ សូមចម្លង Token ពេញពី @BotFather (ឧ. 123456789:ABCdef...)។',
        },
        {status: 400}
      );
    }

    const token = provided || resolveTelegramCredentials().botToken;
    if (!token) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'សូមបញ្ចូល Bot Token ជាមុនសិន ដើម្បីឱ្យប្រព័ន្ធស្វែងរក Chat ID ដោយស្វ័យប្រវត្តិ។',
        },
        {status: 400}
      );
    }

    const [meResp, updResp] = await Promise.all([
      fetch(`https://api.telegram.org/bot${token}/getMe`, {cache: 'no-store'}),
      fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=30`, {
        cache: 'no-store',
      }),
    ]);

    const meData = (await meResp.json()) as {
      ok?: boolean;
      description?: string;
      result?: {username?: string; first_name?: string};
    };

    if (!meResp.ok || !meData?.ok || !meData.result) {
      return NextResponse.json(
        {
          ok: false,
          error:
            meData?.description ||
            'Bot Token មិនត្រឹមត្រូវ។ សូមពិនិត្យ Token ពី @BotFather ម្ដងទៀត។',
        },
        {status: 400}
      );
    }

    const botUsername = meData.result.username
      ? `@${meData.result.username}`
      : meData.result.first_name || null;

    if (!provided) {
      setTelegramRuntimeConfig({botUsername});
    }

    const updData = (await updResp.json()) as {
      ok?: boolean;
      result?: TgUpdate[];
    };

    const seen = new Map<
      string,
      {
        chatId: string;
        title: string;
        type: string;
        username?: string;
        lastText?: string;
      }
    >();

    for (const u of updData?.result || []) {
      const chat =
        u.message?.chat || u.channel_post?.chat || u.my_chat_member?.chat;
      if (!chat || typeof chat.id !== 'number') continue;
      const key = String(chat.id);
      const title =
        chat.title ||
        [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
        (chat.username ? `@${chat.username}` : key);
      seen.set(key, {
        chatId: chat.username && chat.type === 'channel' ? `@${chat.username}` : key,
        title,
        type: chat.type,
        username: chat.username ? `@${chat.username}` : undefined,
        lastText:
          u.message?.text || u.channel_post?.text || undefined,
      });
    }

    const chats = Array.from(seen.values());
    return NextResponse.json({
      ok: true,
      botUsername,
      chats,
      message:
        chats.length === 0
          ? `បានភ្ជាប់ Bot ${botUsername || ''} ជោគជ័យ ប៉ុន្តែរកមិនទាន់ឃើញ Chat ID ទេ! សូមផ្ញើសារ /start ទៅ ${botUsername || 'Bot របស់អ្នក'} ឬ Add Bot ជា Admin ក្នុង Group/Channel រួចផ្ញើសារ ១ ម៉ាត់ សឹមចុចស្វែងរកឡើងវិញ។`
          : `រកឃើញ ${chats.length} Chat/Group/Channel! ចុចជ្រើសរើសខាងក្រោមដើម្បីបំពេញ Chat ID ដោយស្វ័យប្រវត្តិ។`,
    });
  } catch {
    return NextResponse.json(
      {ok: false, error: 'មានបញ្ហាក្នុងការស្វែងរក Chat ID ពី Telegram API។'},
      {status: 500}
    );
  }
}
