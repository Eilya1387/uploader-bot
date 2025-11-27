import { Telegraf, Markup } from "telegraf";
import { UPLOADER_BOT_TOKEN, UPLOADER } from "./config/config.js";
import db from "./bot/database/db.js";

const { OWNER_CHANNEL_ID, SUPER_ADMINS, AUTO_DELETE_DELAY_MS } = UPLOADER;

const bot = new Telegraf(UPLOADER_BOT_TOKEN);
const pendingBatches = new Map();

async function isChannelAdmin(ctx, userId) {
  try {
    const member = await ctx.telegram.getChatMember(OWNER_CHANNEL_ID, userId);
    return ["creator", "administrator"].includes(member.status);
  } catch (e) {
    console.error("getChatMember error:", e.message);
    return false;
  }
}


bot.start(async (ctx) => {
  const text = ctx.message.text || "";
  const parts = text.split(" ");
  const payload = parts[1];

  if (!payload) {
    return ctx.reply("سلام 👋\nبرای دریافت محتوا روی لینک‌هایی که در کانال قرار داده شده کلیک کن.");
  }

  if (!payload.startsWith("u_")) {
    return ctx.reply("شناسه لینک نامعتبر است.");
  }

  const group = await db.getUploadGroupByPublicId(payload);
  if (!group) {
    return ctx.reply("این لینک منقضی شده یا پیدا نشد.");
  }

  // 1. افزایش بازدید
  await db.incrementViewCount(group.id);
  
  // 2. گرفتن بازدید جدید (چون در آبجکت group مقدار قدیمی هست)
  // یک راه سریع اینه که دستی +1 کنی برای نمایش فعلی
  const currentViews = (group.views || 0) + 1;

  const files = await db.getFilesByGroupId(group.id);
  if (!files || files.length === 0) {
    return ctx.reply("هیچ فایلی برای این لینک پیدا نشد.");
  }

  const sentIds = [];

  // ارسال فایل‌ها
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const isLastFile = i === files.length - 1;
    
    // اگر فایل آخر بود، دکمه بازدید رو بهش می‌چسبونیم
    const extra = isLastFile 
      ? Markup.inlineKeyboard([[Markup.button.callback(`👀 ${currentViews} بازدید`, 'noop')]]) 
      : {};

    let m;
    if (f.file_type === "photo") {
      m = await ctx.replyWithPhoto(f.file_id, extra);
    } else if (f.file_type === "video") {
      m = await ctx.replyWithVideo(f.file_id, extra);
    } else if (f.file_type === "document") {
      m = await ctx.replyWithDocument(f.file_id, extra);
    }
    
    if (m) sentIds.push(m.message_id);
  }

  // حذف پیام‌ها بعد از زمان مشخص
  setTimeout(() => {
    for (const mid of sentIds) {
      ctx.telegram.deleteMessage(ctx.chat.id, mid).catch(() => {});
    }
  }, AUTO_DELETE_DELAY_MS);
});

// هندلر دکمه بازدید (که کار خاصی نمیکنه، صرفا نمایشیه)
bot.action('noop', async (ctx) => {
  await ctx.answerCbQuery('تعداد بازدید این پست');
});


bot.on(["photo", "video", "document"], async (ctx) => {
  const fromId = ctx.from.id;
  const chatId = ctx.chat.id;

  if (ctx.chat.type !== "private") return;

  const isAdmin = (await isChannelAdmin(ctx, fromId)) || SUPER_ADMINS.includes(fromId);
  if (!isAdmin) return;


  let fileId;
  let type;
  if (ctx.message.photo) {
    type = "photo";
    fileId = ctx.message.photo.at(-1).file_id;
  } else if (ctx.message.video) {
    type = "video";
    fileId = ctx.message.video.file_id;
  } else if (ctx.message.document) {
    type = "document";
    fileId = ctx.message.document.file_id;
  } else {
    return;
  }


  let batch = pendingBatches.get(fromId);
  if (!batch) {
    batch = { files: [], confirmMessageId: null };
    pendingBatches.set(fromId, batch);
  }

  batch.files.push({
    fileId,
    type,
    messageId: ctx.message.message_id,
  });


  if (batch.files.length === 1) {
    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("✅ تایید آپلود این دسته", `approve_batch_${fromId}`)],
      [Markup.button.callback("❌ لغو", `cancel_batch_${fromId}`)],
    ]);

    const m = await ctx.reply(
      "آیا از آپلود این فایل‌ها مطمئنید؟ (می‌تونی چندتا پشت سر هم بفرستی بعد تایید کنی)",
      keyboard
    );
    batch.confirmMessageId = m.message_id;
  }


  setTimeout(() => {
    ctx.telegram.deleteMessage(chatId, ctx.message.message_id).catch(() => {});
  }, AUTO_DELETE_DELAY_MS);
});


bot.on("callback_query", async (ctx) => {
  const data = ctx.callbackQuery.data;
  const fromId = ctx.from.id;

  if (data === `approve_batch_${fromId}`) {
    const batch = pendingBatches.get(fromId);
    if (!batch || batch.files.length === 0) {
      await ctx.answerCbQuery("چیزی برای تایید نیست.", { show_alert: true });
      return;
    }


    const publicId = `u_${Math.random().toString(36).slice(2, 10)}`;


    const groupId = await db.createUploadGroup(publicId, fromId);

    let pos = 1;
    for (const f of batch.files) {
      await db.addUploadFile(groupId, f.fileId, f.type, pos++);
    }

    pendingBatches.delete(fromId);

    const botInfo = await ctx.telegram.getMe();
    const link = `https://t.me/${botInfo.username}?start=${publicId}`;

    await ctx.editMessageText(`✅ این دسته تایید شد.\n🔗 لینک:\n${link}`);
    await ctx.answerCbQuery("تایید شد.");
  } else if (data === `cancel_batch_${fromId}`) {
    pendingBatches.delete(fromId);
    await ctx.editMessageText("❌ این دسته لغو شد.");
    await ctx.answerCbQuery("لغو شد.");
  } else {
    await ctx.answerCbQuery();
  }
});


bot.launch().then(() => console.log("🚀 Uploader bot started"));
