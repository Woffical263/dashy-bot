require("dotenv").config();

const { monitoring } = require("sillydev/monitoring");

monitoring.init({
  service: "Dash",
  environment: "production",
  runtimeMetrics: true,
  captureUnhandled: true
});


const fs = require("fs");
const path = require("path");

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  AttachmentBuilder
} = require("discord.js");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildPresences
  ]
});

client.on("error", error => {
  console.error("[Discord Client Error]", error);
});

process.on("unhandledRejection", error => {
  console.error("[Unhandled Promise Rejection]", error);
});

const API = "https://api.dashblocks.org";

const DASH_DISCORD_ID = "1556158121515421807";
const OWNER_ID = "802932362718609498";

const SUPABASE_URL = process.env.SUPABASE_URL;
const HEARTBEAT_SECRET = process.env.DASH_BOT_HEARTBEAT_SECRET;
const DASH_MONITOR_SECRET = process.env.DASH_MONITOR_SECRET;
const DASH_MANAGE_SECRET = process.env.DASH_MANAGE_SECRET;

let heartbeatTimer = null;
let dashIsOnline = false;

// --------------------------------------------------
// PERSISTENT STORAGE
// --------------------------------------------------

const SETTINGS_FILE = path.join(__dirname, "invite-filter-settings.json");
const USER_DATA_FILE = path.join(__dirname, "dash-user-settings.json");

let inviteSettings = {};
let userData = {
  banList: [],
  languages: {}
};

function loadInviteSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      inviteSettings = JSON.parse(
        fs.readFileSync(SETTINGS_FILE, "utf8")
      );
    }
    console.log("Invite filter settings loaded.");
  } catch (error) {
    console.error("Invite settings loading error:", error);
    inviteSettings = {};
  }
}

function saveInviteSettings() {
  try {
    fs.writeFileSync(
      SETTINGS_FILE,
      JSON.stringify(inviteSettings, null, 2)
    );
    return true;
  } catch (error) {
    console.error("Invite settings saving error:", error);
    return false;
  }
}

function loadUserData() {
  try {
    if (fs.existsSync(USER_DATA_FILE)) {
      const saved = JSON.parse(
        fs.readFileSync(USER_DATA_FILE, "utf8")
      );

      userData = {
        banList: Array.isArray(saved.banList) ? saved.banList : [],
        languages: saved.languages || {}
      };
    }

    console.log("Dash user settings loaded.");
  } catch (error) {
    console.error("User settings loading error:", error);
    userData = { banList: [], languages: {} };
  }
}

function saveUserData() {
  try {
    fs.writeFileSync(
      USER_DATA_FILE,
      JSON.stringify(userData, null, 2)
    );
    return true;
  } catch (error) {
    console.error("User settings saving error:", error);
    return false;
  }
}

function getGuildSettings(guildId) {
  return inviteSettings[guildId] || {
    enabled: false,
    exemptChannelId: null
  };
}

function getLanguage(userId) {
  const language = userData.languages[userId];
  return ["en", "es", "ru"].includes(language) ? language : "en";
}

function isBlacklisted(userId) {
  return userData.banList.includes(userId);
}

function accessDeniedEmbed() {
  return new EmbedBuilder()
    .setColor(0xE74C3C)
    .setTitle("⛔ Access Denied")
    .setDescription(
      "You are not allowed to use Dash API Bot commands on Discord. Due to previous violations of Dash rules, your access has been revolked. This access has been revolked to protect against abuse. If this is a mistake, contact Woffical263 directly on Discord."
    );
}

async function checkBlacklist(interaction) {
  if (!isBlacklisted(interaction.user.id)) return false;

  const payload = { embeds: [accessDeniedEmbed()], ephemeral: true };

  if (interaction.deferred || interaction.replied) {
    await interaction.followUp(payload);
  } else {
    await interaction.reply(payload);
  }

  return true;
}

function makeEmbed(title, description, color = 0x3498DB, footer = "Dash") {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: footer });
}

function safe(value, fallback = "Unknown") {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  return String(value);
}

function projectUrl(id) {
  return `https://dashblocks.org/editor.html#${id}`;
}

function userUrl(id) {
  return `https://dashblocks.org/user.html#${id}`;
}

function studioUrl(id) {
  return `https://dashblocks.org/studios/${id}`;
}

async function fetchJson(url) {
  const response = await fetch(url);
  let data = null;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  return { response, data };
}

// --------------------------------------------------
// LANGUAGE TEXT
// --------------------------------------------------

const TEXT = {
  en: {
    projectUsage: ["🔎 Project Lookup", "Find a DashBlocks project by its ID.", "Dash • Project Explorer"],
    projectError: ["❌ Project Not Found", "We couldn't retrieve that project. Check the ID and try again.", "Dash • API Error"],
    userUsage: ["👤 User Lookup", "Look up a DashBlocks user by ID or username.\n\n**Usage:** `/user id:<id or username>`", "Dash • User Explorer"],
    userError: ["❌ User Not Found", "We couldn't retrieve that user. Check the ID or username and try again.", "Dash • API Error"],
    latest: ["🆕 Latest DashBlocks Projects", "Recently uploaded projects on DashBlocks.", "Creator", "Dash • Latest Projects"],
    latestError: ["❌ Latest Projects Unavailable", "Couldn't retrieve the latest projects. Please try again shortly.", "Dash • API Error"],
    featured: ["✦ DashBlocks • Featured Projects", "Discover projects featured on DashBlocks.", "Creator", "Dash • Featured Projects"],
    featuredError: ["❌ Featured Projects Unavailable", "Couldn't retrieve featured projects. Please try again shortly.", "Dash • API Error"],
    studios: ["🏛️ Featured Studios", "Explore some of the studios featured on DashBlocks.", "Owner", "Dash • Studio Explorer"],
    studiosError: ["⚠️ Featured Studios Unavailable", "Couldn't retrieve featured studios. Please try again later.", "Dash • API Error"],
    studioError: ["⚠️ Studio Not Found", "Couldn't find that studio. Check the ID and try again.", "Dash • API Error"],
    comments: ["💬 Comments", "Total comments", "Date", "Dash • Comments"],
    commentsError: ["❌ Comments Unavailable", "Couldn't retrieve comments. Please try again later.", "Dash • API Error"],
    commentsDisabled: ["💬 Comments Disabled", "Comments are disabled for this project.", "Dash • Comments"],
    compare: ["⚖️ DashBlocks • Project Comparison", "Compare two DashBlocks projects.", "Dash • Project Comparison"],
    random: ["🎲 DashBlocks • Random Project", "Discover a randomly selected featured project!", "Dash • Random Project"],
    randomError: ["❌ Random Project Unavailable", "Couldn't retrieve a project. Please try again later.", "Dash • API Error"],
    tie: "Tie"
  },

  es: {
    projectUsage: ["🔎 Buscar proyecto", "Busca un proyecto de DashBlocks por su ID.", "Dash • Explorador de proyectos"],
    projectError: ["❌ Proyecto no encontrado", "No pudimos obtener ese proyecto. Comprueba el ID e inténtalo de nuevo.", "Dash • Error de API"],
    userUsage: ["👤 Buscar usuario", "Busca un usuario de DashBlocks por ID o nombre de usuario.\n\n**Uso:** `/user id:<ID o nombre>`", "Dash • Explorador de usuarios"],
    userError: ["❌ Usuario no encontrado", "No pudimos encontrar ese usuario. Comprueba el ID o nombre e inténtalo de nuevo.", "Dash • Error de API"],
    latest: ["🆕 Últimos proyectos de DashBlocks", "Proyectos subidos recientemente a DashBlocks.", "Creador", "Dash • Últimos proyectos"],
    latestError: ["❌ Últimos proyectos no disponibles", "No se pudieron obtener los últimos proyectos. Inténtalo de nuevo en unos momentos.", "Dash • Error de API"],
    featured: ["✦ DashBlocks • Proyectos destacados", "Descubre los proyectos destacados de DashBlocks.", "Creador", "Dash • Proyectos destacados"],
    featuredError: ["❌ Proyectos destacados no disponibles", "No se pudieron obtener los proyectos destacados. Inténtalo de nuevo en unos momentos.", "Dash • Error de API"],
    studios: ["🏛️ Estudios destacados", "Explora algunos de los estudios destacados de DashBlocks.", "Propietario", "Dash • Explorador de estudios"],
    studiosError: ["⚠️ Estudios no disponibles", "No se pudieron obtener los estudios destacados. Inténtalo de nuevo más tarde.", "Dash • Error de API"],
    studioError: ["⚠️ Estudio no encontrado", "No se pudo encontrar ese estudio. Comprueba el ID e inténtalo de nuevo.", "Dash • Error de API"],
    comments: ["💬 Comentarios", "Total de comentarios", "Fecha", "Dash • Comentarios"],
    commentsError: ["❌ Comentarios no disponibles", "No se pudieron obtener los comentarios. Inténtalo de nuevo más tarde.", "Dash • Error de API"],
    commentsDisabled: ["💬 Comentarios desactivados", "Los comentarios están desactivados para este proyecto.", "Dash • Comentarios"],
    compare: ["⚖️ Comparación de proyectos", "Compara dos proyectos de DashBlocks.", "Dash • Comparación de proyectos"],
    random: ["🎲 DashBlocks • Proyecto aleatorio", "¡Descubre un proyecto destacado al azar!", "Dash • Proyecto aleatorio"],
    randomError: ["❌ Proyecto aleatorio no disponible", "No se pudo obtener un proyecto. Inténtalo de nuevo más tarde.", "Dash • Error de API"],
    tie: "Empate"
  },

  ru: {
    projectUsage: ["🔎 Поиск проекта", "Найдите проект DashBlocks по его ID.", "Dash • Обозреватель проектов"],
    projectError: ["❌ Проект не найден", "Не удалось получить этот проект. Проверьте ID и попробуйте снова.", "Dash • Ошибка API"],
    userUsage: ["👤 Поиск пользователя", "Найдите пользователя DashBlocks по ID или имени пользователя.\n\n**Использование:** `/user id:<ID или имя>`", "Dash • Обозреватель пользователей"],
    userError: ["❌ Пользователь не найден", "Не удалось найти пользователя. Проверьте ID или имя и попробуйте снова.", "Dash • Ошибка API"],
    latest: ["🆕 Последние проекты DashBlocks", "Недавно опубликованные проекты на DashBlocks.", "Автор", "Dash • Последние проекты"],
    latestError: ["❌ Последние проекты недоступны", "Не удалось получить последние проекты. Попробуйте ещё раз позже.", "Dash • Ошибка API"],
    featured: ["✦ DashBlocks • Избранные проекты", "Откройте для себя избранные проекты DashBlocks.", "Автор", "Dash • Избранные проекты"],
    featuredError: ["❌ Избранные проекты недоступны", "Не удалось получить избранные проекты. Попробуйте ещё раз позже.", "Dash • Ошибка API"],
    studios: ["🏛️ Избранные студии", "Исследуйте избранные студии DashBlocks.", "Владелец", "Dash • Обозреватель студий"],
    studiosError: ["⚠️ Студии недоступны", "Не удалось получить избранные студии. Попробуйте позже.", "Dash • Ошибка API"],
    studioError: ["⚠️ Студия не найдена", "Не удалось найти эту студию. Проверьте ID и попробуйте снова.", "Dash • Ошибка API"],
    comments: ["💬 Комментарии", "Всего комментариев", "Дата", "Dash • Комментарии"],
    commentsError: ["❌ Комментарии недоступны", "Не удалось получить комментарии. Попробуйте позже.", "Dash • Ошибка API"],
    commentsDisabled: ["💬 Комментарии отключены", "Комментарии для этого проекта отключены.", "Dash • Комментарии"],
    compare: ["⚖️ Сравнение проектов", "Сравните два проекта DashBlocks.", "Dash • Сравнение проектов"],
    random: ["🎲 DashBlocks • Случайный проект", "Откройте для себя случайный избранный проект!", "Dash • Случайный проект"],
    randomError: ["❌ Случайный проект недоступен", "Не удалось получить проект. Попробуйте позже.", "Dash • Ошибка API"],
    tie: "Ничья"
  }
};

function getText(interaction) {
  return TEXT[getLanguage(interaction.user.id)] || TEXT.en;
}

// --------------------------------------------------
// SLASH COMMAND DEFINITIONS
// --------------------------------------------------

const inviteFilterCommand = new SlashCommandBuilder()
  .setName("invitefilter")
  .setDescription("Configure Discord invite filtering")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s => s.setName("on").setDescription("Enable invite filtering"))
  .addSubcommand(s => s.setName("off").setDescription("Disable invite filtering"))
  .addSubcommand(s => s.setName("settings").setDescription("View invite filter settings"))
  .addSubcommandGroup(g =>
    g.setName("exempt")
      .setDescription("Manage the exempt channel")
      .addSubcommand(s =>
        s.setName("set")
          .setDescription("Set the exempt channel")
          .addChannelOption(o =>
            o.setName("channel")
              .setDescription("Channel where invites are allowed")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true)
          )
      )
      .addSubcommand(s =>
        s.setName("remove").setDescription("Remove the exempt channel")
      )
  );

const mysteryruleCommand = new SlashCommandBuilder()
  .setName("mysteryrule")
  .setDescription("Show the Mystery Rule Theme");

const dtestCommand = new SlashCommandBuilder()
  .setName("dtest")
  .setDescription("Test Dash");

const projectCommand = new SlashCommandBuilder()
  .setName("project")
  .setDescription("Look up a DashBlocks project")
  .addStringOption(o =>
    o.setName("id").setDescription("Project ID").setRequired(true)
  );

const userCommand = new SlashCommandBuilder()
  .setName("user")
  .setDescription("Look up a DashBlocks user")
  .addStringOption(o =>
    o.setName("id").setDescription("User ID or username").setRequired(true)
  );

const latestCommand = new SlashCommandBuilder()
  .setName("latest")
  .setDescription("Show the latest DashBlocks projects");

const searchCommand = new SlashCommandBuilder()
  .setName("search")
  .setDescription("Search DashBlocks projects")
  .addStringOption(o =>
    o.setName("query").setDescription("Search query").setRequired(true)
  );

const featuredCommand = new SlashCommandBuilder()
  .setName("featured")
  .setDescription("Show featured DashBlocks projects");

const studiosCommand = new SlashCommandBuilder()
  .setName("studios")
  .setDescription("Show featured studios or look up a studio")
  .addStringOption(o =>
    o.setName("id").setDescription("Optional studio ID").setRequired(false)
  );

const randomCommand = new SlashCommandBuilder()
  .setName("random")
  .setDescription("Show a random featured project");

const compareCommand = new SlashCommandBuilder()
  .setName("compare")
  .setDescription("Compare two DashBlocks projects")
  .addStringOption(o =>
    o.setName("id1").setDescription("First project ID").setRequired(true)
  )
  .addStringOption(o =>
    o.setName("id2").setDescription("Second project ID").setRequired(true)
  );

const commentsCommand = new SlashCommandBuilder()
  .setName("comments")
  .setDescription("View DashBlocks comments")
  .addSubcommand(s =>
    s.setName("project")
      .setDescription("View project comments")
      .addStringOption(o => o.setName("id").setDescription("Project ID").setRequired(true))
  )
  .addSubcommand(s =>
    s.setName("studio")
      .setDescription("View studio comments")
      .addStringOption(o => o.setName("id").setDescription("Studio ID").setRequired(true))
  )
  .addSubcommand(s =>
    s.setName("user")
      .setDescription("View user comments")
      .addStringOption(o => o.setName("id").setDescription("User ID").setRequired(true))
  );

const ruleCommand = new SlashCommandBuilder()
  .setName("rule")
  .setDescription("Show a DashBlocks community rule")
  .addStringOption(o =>
    o.setName("category")
      .setDescription("Rule category")
      .setRequired(true)
      .addChoices(
        { name: "No Swearing", value: "swear" },
        { name: "Respect Everyone", value: "respect" },
        { name: "No All Caps", value: "caps" },
        { name: "Stay On-Topic", value: "topic" },
        { name: "No NSFW", value: "nsfw" },
        { name: "No Flood", value: "flood" },
        { name: "No Spam", value: "spam" },
        { name: "Stay Safe Online", value: "secure" },
        { name: "Follow Discord TOS", value: "discordtos" },
        { name: "Dash TOS", value: "dashtos" },
        { name: "Dash Privacy Policy", value: "dashpp" }
      )
  )
  .addUserOption(o =>
    o.setName("user").setDescription("Optional user to warn").setRequired(false)
  );

const dblacklistCommand = new SlashCommandBuilder()
  .setName("dblacklist")
  .setDescription("Manage the global Dash blacklist")
  .addSubcommand(s =>
    s.setName("add")
      .setDescription("Blacklist a user")
      .addStringOption(o => o.setName("user_id").setDescription("Discord user ID").setRequired(true))
  )
  .addSubcommand(s =>
    s.setName("remove")
      .setDescription("Remove a user from the blacklist")
      .addStringOption(o => o.setName("user_id").setDescription("Discord user ID").setRequired(true))
  )
  .addSubcommand(s =>
    s.setName("list").setDescription("View the global blacklist")
  );

const dstatusCommand = new SlashCommandBuilder()
  .setName("dstatus")
  .setDescription("View Dash system health");

const dlanguageCommand = new SlashCommandBuilder()
  .setName("dlanguage")
  .setDescription("Change your Dash command language")
  .addStringOption(o =>
    o.setName("language")
      .setDescription("Choose your language")
      .setRequired(true)
      .addChoices(
        { name: "English", value: "en" },
        { name: "Español", value: "es" },
        { name: "Русский", value: "ru" }
      )
  );


const scheduleCommand = new SlashCommandBuilder()
  .setName("schedule")
  .setDescription("Manage scheduled messages for this server")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s =>
    s.setName("create")
      .setDescription("Create a scheduled message")
      .addChannelOption(o =>
        o.setName("channel")
          .setDescription("Channel where the message will be sent")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true)
      )
      .addIntegerOption(o =>
        o.setName("interval")
          .setDescription("Repeat interval in seconds (60 to 31536000)")
          .setMinValue(60)
          .setMaxValue(31536000)
          .setRequired(true)
      )
      .addStringOption(o =>
        o.setName("message")
          .setDescription("Message to send")
          .setMaxLength(2000)
          .setRequired(true)
      )
  )
  .addSubcommand(s =>
    s.setName("list")
      .setDescription("List this server's scheduled messages")
  )
  .addSubcommand(s =>
    s.setName("pause")
      .setDescription("Pause a scheduled message")
      .addStringOption(o =>
        o.setName("schedule_id")
          .setDescription("ID of the schedule")
          .setRequired(true)
      )
  )
  .addSubcommand(s =>
    s.setName("resume")
      .setDescription("Resume a scheduled message")
      .addStringOption(o =>
        o.setName("schedule_id")
          .setDescription("ID of the schedule")
          .setRequired(true)
      )
  )
  .addSubcommand(s =>
    s.setName("edit")
      .setDescription("Edit a scheduled message")
      .addStringOption(o =>
        o.setName("schedule_id")
          .setDescription("ID of the schedule")
          .setRequired(true)
      )
      .addStringOption(o =>
        o.setName("type")
          .setDescription("What would you like to edit?")
          .setRequired(true)
          .addChoices(
            { name: "Message", value: "message" },
            { name: "Interval", value: "interval" }
          )
      )
      .addStringOption(o =>
        o.setName("message")
          .setDescription("New message (when editing the message)")
          .setMaxLength(2000)
          .setRequired(false)
      )
      .addIntegerOption(o =>
        o.setName("interval")
          .setDescription("New interval in seconds (60 to 31536000)")
          .setMinValue(60)
          .setMaxValue(31536000)
          .setRequired(false)
      )
  )
  .addSubcommand(s =>
    s.setName("delete")
      .setDescription("Permanently delete a scheduled message")
      .addStringOption(o =>
        o.setName("schedule_id")
          .setDescription("ID of the schedule")
          .setRequired(true)
      )
  );

// --------------------------------------------------
// HEARTBEAT
// --------------------------------------------------

async function sendHeartbeat() {
  if (!SUPABASE_URL || !HEARTBEAT_SECRET) {
    console.error("Dash heartbeat configuration is missing.");
    return;
  }

  try {
    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/dash-heartbeat`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-dash-heartbeat-secret": HEARTBEAT_SECRET
        },
        body: JSON.stringify({})
      }
    );

    if (!response.ok) {
      console.error("Heartbeat failed:", response.status);
      return;
    }

    console.log("Dash heartbeat sent successfully.");
  } catch (error) {
    console.error("Heartbeat error:", error.message);
  }
}

function setDashOnline(online) {
  if (online === dashIsOnline) return;

  dashIsOnline = online;

  if (online) {
    console.log("Dash is online. Starting heartbeat.");
    sendHeartbeat();

    heartbeatTimer = setInterval(sendHeartbeat, 60000);
  } else {
    console.log("Dash is offline. Stopping heartbeat.");

    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }
}

// --------------------------------------------------
// EMBED HELPERS
// --------------------------------------------------

function createProjectEmbed(project) {
  const embed = new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle(`📁 ${safe(project.name, "Untitled Project")}`)
    .setURL(projectUrl(project.id))
    .setDescription(
      String(project.description || "No description provided.").slice(0, 4000)
    )
    .addFields(
      { name: "🔗 Open Project", value: `[Open project](${projectUrl(project.id)})`, inline: false },
      { name: "👤 Creator", value: safe(project.author?.username), inline: true },
      { name: "👁️ Views", value: safe(project.stats?.views, "0"), inline: true },
      { name: "🔥 Fires", value: safe(project.stats?.fires, "0"), inline: true },
      { name: "⑂ Forks", value: safe(project.stats?.forks, "0"), inline: true }
    )
    .setFooter({ text: "Dash • Project Explorer" });

  if (project.id !== undefined) {
    embed.setThumbnail(`${API}/projects/thumbnails/${project.id}`);
  }

  return embed;
}

function createListEmbed(title, description, projects, creatorLabel, footer) {
  const embed = new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: footer });

  projects.slice(0, 3).forEach((project, index) => {
    embed.addFields({
      name: `${String(index + 1).padStart(2, "0")} • ${safe(project.name, "Untitled Project")}`,
      value:
        `**${creatorLabel}:** ${safe(project.author?.username)}\n` +
        `**ID:** ${safe(project.id)}\n` +
        `[Open Project](${projectUrl(project.id)})`,
      inline: false
    });
  });

  return embed;
}

function createUserEmbed(user, language) {
  const labels = {
    en: ["Role", "Projects", "Followers", "Following", "Open Profile", "About", "DashBlocks member profile", "User ID"],
    es: ["Rol", "Proyectos", "Seguidores", "Siguiendo", "Abrir perfil", "Sobre mí", "Perfil de miembro de DashBlocks", "ID de usuario"],
    ru: ["Роль", "Проекты", "Подписчики", "Подписки", "Открыть профиль", "О себе", "Профиль участника DashBlocks", "ID пользователя"]
  }[language] || ["Role", "Projects", "Followers", "Following", "Open Profile", "About", "DashBlocks member profile", "User ID"];

  const stats = user.profile?.stats || {};
  const id = user.id;

  return new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle(`👤 ${safe(user.username)}`)
    .setDescription(
      `${labels[6]}\n\n**${labels[7]}:** ${id}\n\n**📝 ${labels[5]}**\n${safe(user.profile?.description, "No description provided.")}`
    )
    .addFields(
      { name: `⭐ ${labels[0]}`, value: safe(user.role, "Member"), inline: true },
      { name: `📁 ${labels[1]}`, value: safe(stats.projects, "0"), inline: true },
      { name: `👥 ${labels[2]}`, value: safe(stats.followers, "0"), inline: true },
      { name: `➡️ ${labels[3]}`, value: safe(stats.following, "0"), inline: true },
      { name: `🔗 ${labels[4]}`, value: `[${labels[4]}](${userUrl(id)})`, inline: false }
    )
    .setThumbnail(
      user.profile?.avatarId
        ? `${API}/users/avatars/${user.profile.avatarId}`
        : null
    )
    .setFooter({
      text: language === "es"
        ? "Dash • Explorador de usuarios"
        : language === "ru"
          ? "Dash • Обозреватель пользователей"
          : "Dash • User Explorer"
    });
}

// --------------------------------------------------
// READY AND COMMAND REGISTRATION
// --------------------------------------------------

client.once("ready", async () => {
  console.log(`Dash Link Preview is online as ${client.user.tag}`);

  loadInviteSettings();
  loadUserData();

  try {
    const existingCommands = await client.application.commands.fetch();

    const allCommands = [
      inviteFilterCommand,
      mysteryruleCommand,
      dtestCommand,
      projectCommand,
      userCommand,
      latestCommand,
      searchCommand,
      featuredCommand,
      studiosCommand,
      randomCommand,
      compareCommand,
      commentsCommand,
      ruleCommand,
      dblacklistCommand,
      dstatusCommand,
      dlanguageCommand,
      scheduleCommand
    ];

    for (const command of allCommands) {
      const existing = existingCommands.find(
        item => item.name === command.name
      );

      if (existing) {
        await client.application.commands.edit(
          existing.id,
          command.toJSON()
        );
      } else {
        await client.application.commands.create(command.toJSON());
      }

      console.log(`${command.name} command registered.`);
    }

    console.log("All slash commands registered.");
  } catch (error) {
    console.error("Slash command registration error:", error);
  }

  const dashPresence = client.guilds.cache
    .map(guild => guild.presences.cache.get(DASH_DISCORD_ID))
    .find(presence => presence);

  const online = dashPresence
    ? ["online", "idle", "dnd"].includes(dashPresence.status)
    : false;

  setDashOnline(online);
});

client.on("presenceUpdate", (oldPresence, newPresence) => {
  const userId = newPresence?.userId ?? oldPresence?.userId;
  if (userId !== DASH_DISCORD_ID) return;

  const status = newPresence?.status ?? "offline";
  const online = ["online", "idle", "dnd"].includes(status);

  console.log(`Dash presence changed: ${status}`);
  setDashOnline(online);
});

// --------------------------------------------------
// INVITE FILTER COMMAND
// --------------------------------------------------

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "invitefilter") return;

  if (!interaction.guildId) {
    return interaction.reply({
      content: "This command can only be used in a server.",
      ephemeral: true
    });
  }

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({
      content: "You need the Manage Server permission to use this command.",
      ephemeral: true
    });
  }

  const guildId = interaction.guildId;
  const subcommand = interaction.options.getSubcommand();
  const group = interaction.options.getSubcommandGroup(false);
  const settings = getGuildSettings(guildId);

  if (subcommand === "on") {
    settings.enabled = true;
    inviteSettings[guildId] = settings;

    if (!saveInviteSettings()) {
      return interaction.reply({ content: "❌ Could not save the settings.", ephemeral: true });
    }

    return interaction.reply({ content: "✅ Discord invite filtering is now **ON**.", ephemeral: true });
  }

  if (subcommand === "off") {
    settings.enabled = false;
    inviteSettings[guildId] = settings;

    if (!saveInviteSettings()) {
      return interaction.reply({ content: "❌ Could not save the settings.", ephemeral: true });
    }

    return interaction.reply({ content: "🔴 Discord invite filtering is now **OFF**.", ephemeral: true });
  }

  if (group === "exempt" && subcommand === "set") {
    const channel = interaction.options.getChannel("channel");

    if (!channel || channel.guildId !== guildId) {
      return interaction.reply({
        content: "Please select a text channel from this server.",
        ephemeral: true
      });
    }

    settings.exemptChannelId = channel.id;
    inviteSettings[guildId] = settings;

    if (!saveInviteSettings()) {
      return interaction.reply({ content: "❌ Could not save the settings.", ephemeral: true });
    }

    return interaction.reply({
      content: `✅ ${channel} is now the exempt channel. Discord invites are allowed there.`,
      ephemeral: true
    });
  }

  if (group === "exempt" && subcommand === "remove") {
    if (!settings.exemptChannelId) {
      return interaction.reply({ content: "There is no exempt channel configured.", ephemeral: true });
    }

    settings.exemptChannelId = null;
    inviteSettings[guildId] = settings;

    if (!saveInviteSettings()) {
      return interaction.reply({ content: "❌ Could not save the settings.", ephemeral: true });
    }

    return interaction.reply({ content: "✅ The exempt channel has been removed.", ephemeral: true });
  }

  if (subcommand === "settings") {
    const embed = new EmbedBuilder()
      .setColor(0x3498DB)
      .setTitle("🛡️ Invite Filter Settings")
      .addFields(
        {
          name: "Filter Status",
          value: settings.enabled ? "🟢 ON" : "🔴 OFF",
          inline: true
        },
        {
          name: "Exempt Channel",
          value: settings.exemptChannelId ? `<#${settings.exemptChannelId}>` : "None",
          inline: true
        }
      )
      .setFooter({ text: "Dash • Server Configuration" });

    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
});

// --------------------------------------------------
// MAIN DASH COMMAND HANDLER
// --------------------------------------------------

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.commandName;

  const dashCommands = [
    "dtest", "project", "user", "latest", "search",
    "featured", "studios", "random", "compare",
    "comments", "rule", "dstatus", "dlanguage"
  ];

  if (!dashCommands.includes(command)) return;

  if (await checkBlacklist(interaction)) return;

  const language = getLanguage(interaction.user.id);
  const t = getText(interaction);

  if (command === "dlanguage") {
    const selected = interaction.options.getString("language");
    userData.languages[interaction.user.id] = selected;

    if (!saveUserData()) {
      return interaction.reply({
        content: "❌ Could not save your language preference.",
        ephemeral: true
      });
    }

    const messages = {
      en: "✅ Your language is now English.",
      es: "✅ Tu idioma ahora es español.",
      ru: "✅ Теперь ваш язык — русский."
    };

    return interaction.reply({
      content: messages[selected],
      ephemeral: true
    });
  }

  if (command === "dtest") {
    const messages = {
      en: [`Hello ${interaction.user.username}!`, "If you see this message, the action worked correctly."],
      es: [`¡Hola ${interaction.user.username}!`, "Si ves este mensaje, la acción se ejecutó correctamente."],
      ru: [`Привет ${interaction.user.username}!`, "Если ты видишь это сообщение, команда выполнена успешно."]
    };

    return interaction.reply({
      content: `${messages[language][0]}\n${messages[language][1]}`
    });
  }

  if (command === "project") {
    await interaction.deferReply();

    const id = interaction.options.getString("id");

    try {
      const { response, data } = await fetchJson(
        `${API}/projects/${encodeURIComponent(id)}`
      );

      const project = data?.project;

      if (!response.ok || !project) {
        return interaction.editReply({
          embeds: [makeEmbed(...t.projectError, 0xE74C3C)]
        });
      }

      return interaction.editReply({
        embeds: [createProjectEmbed(project)]
      });
    } catch (error) {
      console.error("Project command error:", error);
      return interaction.editReply({
        embeds: [makeEmbed(...t.projectError, 0xE74C3C)]
      });
    }
  }

  if (command === "user") {
    await interaction.deferReply();

    const id = interaction.options.getString("id");

    try {
      const { response, data } = await fetchJson(
        `${API}/users/${encodeURIComponent(id)}`
      );

      if (!response.ok || !data?.user) {
        return interaction.editReply({
          embeds: [makeEmbed(...t.userError, 0xE74C3C)]
        });
      }

      return interaction.editReply({
        embeds: [createUserEmbed(data.user, language)]
      });
    } catch (error) {
      console.error("User command error:", error);
      return interaction.editReply({
        embeds: [makeEmbed(...t.userError, 0xE74C3C)]
      });
    }
  }

  if (command === "latest" || command === "featured") {
    await interaction.deferReply();

    const latest = command === "latest";
    const url = latest
      ? `${API}/projects/latest`
      : `${API}/featured/projects/?limit=20&offset=0`;

    try {
      const { response, data } = await fetchJson(url);

      if (!response.ok) {
        const err = latest ? t.latestError : t.featuredError;
        return interaction.editReply({
          embeds: [makeEmbed(err[0], err[1], 0xE74C3C, err[2])]
        });
      }

      const projects =
        data?.results ||
        data?.projects ||
        data?.latest ||
        data?.items ||
        (Array.isArray(data) ? data : []);

      if (!projects.length) {
        const err = latest ? t.latestError : t.featuredError;
        return interaction.editReply({
          embeds: [makeEmbed(err[0], err[1], 0xE74C3C, err[2])]
        });
      }

      const details = latest ? t.latest : t.featured;

      return interaction.editReply({
        embeds: [
          createListEmbed(
            details[0],
            details[1],
            projects,
            details[2],
            details[3]
          )
        ]
      });
    } catch (error) {
      console.error(`${command} command error:`, error);
      const err = latest ? t.latestError : t.featuredError;

      return interaction.editReply({
        embeds: [makeEmbed(err[0], err[1], 0xE74C3C, err[2])]
      });
    }
  }

  if (command === "search") {
    await interaction.deferReply();

    const query = interaction.options.getString("query");

    try {
      const { response, data } = await fetchJson(
        `${API}/search/projects?q=${encodeURIComponent(query)}&limit=40&offset=0`
      );

      if (!response.ok) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Search Failed",
              `The API couldn't complete your search. Please try again shortly.\n\n**HTTP Status:** ${response.status}`,
              0xE74C3C,
              "Dash • API Error"
            )
          ]
        });
      }

      const projects = data?.results || [];

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle("🔎 Search Results")
        .setDescription(
          `Results for: ${query}\n\n**Total matches:** ${data?.total ?? projects.length}`
        )
        .setFooter({ text: "Dash • Project Search" });

      projects.slice(0, 3).forEach((project, index) => {
        embed.addFields({
          name: `${String(index + 1).padStart(2, "0")} • ${safe(project.name)}`,
          value:
            `**Creator:** ${safe(project.author?.username)}\n` +
            `**ID:** ${safe(project.id)}\n` +
            `[Open Project](${projectUrl(project.id)})`
        });
      });

      if (!projects.length) {
        embed.setDescription(`Results for: ${query}\n\n**No projects found.**`);
      }

      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Search command error:", error);
      return interaction.editReply("❌ Something went wrong while searching.");
    }
  }

  if (command === "studios") {
    await interaction.deferReply();

    const id = interaction.options.getString("id");

    try {
      if (!id) {
        const { response, data } = await fetchJson(
          `${API}/featured/studios/?limit=20&offset=0`
        );

        const studios = data?.studios || data?.results || [];

        if (!response.ok || !studios.length) {
          return interaction.editReply({
            embeds: [makeEmbed(t.studiosError[0], t.studiosError[1], 0xE74C3C, t.studiosError[2])]
          });
        }

        const embed = new EmbedBuilder()
          .setColor(0x3498DB)
          .setTitle(t.studios[0])
          .setDescription(t.studios[1])
          .setFooter({ text: t.studios[3] });

        studios.slice(0, 3).forEach((studio, index) => {
          embed.addFields({
            name: `${String(index + 1).padStart(2, "0")} • ${safe(studio.name)}`,
            value:
              `**${t.studios[2]}:** ${safe(studio.owner?.username)}\n` +
              `**ID:** ${safe(studio.id)}\n` +
              `[Open Studio](${studioUrl(studio.id)})`
          });
        });

        return interaction.editReply({ embeds: [embed] });
      }

      const { response, data } = await fetchJson(
        `${API}/studios/${encodeURIComponent(id)}`
      );

      const studio = data?.studio;

      if (!response.ok || !studio) {
        return interaction.editReply({
          embeds: [makeEmbed(t.studioError[0], t.studioError[1], 0xE74C3C, t.studioError[2])]
        });
      }

      const labels = {
        en: ["Studio ID", "Owner", "Projects", "Comments", "Project Submissions", "Allowed", "Not allowed", "Created", "Open Studio"],
        es: ["ID del estudio", "Propietario", "Proyectos", "Comentarios", "Estado de proyectos", "Permitidos", "No permitidos", "Creado", "Abrir estudio"],
        ru: ["ID студии", "Владелец", "Проекты", "Комментарии", "Проекты", "Разрешены", "Запрещены", "Создана", "Открыть студию"]
      }[language];

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(`🏛️ ${safe(studio.name)}`)
        .setDescription(safe(studio.description, "No description provided."))
        .addFields(
          { name: `🆔 ${labels[0]}`, value: safe(studio.id), inline: true },
          { name: `👤 ${labels[1]}`, value: safe(studio.owner?.username), inline: true },
          { name: `📁 ${labels[2]}`, value: safe(studio.projectsCount, "0"), inline: true },
          { name: `💬 ${labels[3]}`, value: safe(studio.commentsCount, "0"), inline: true },
          {
            name: `📌 ${labels[4]}`,
            value: studio.allowProjects ? labels[5] : labels[6],
            inline: true
          },
          { name: `📅 ${labels[7]}`, value: safe(studio.createdAt), inline: true },
          { name: `🔗 ${labels[8]}`, value: `[${labels[8]}](${studioUrl(studio.id)})` }
        )
        .setFooter({ text: t.studios[3] });

      if (studio.thumbnailId) {
        embed.setThumbnail(`${API}/studios/thumbnails/${studio.thumbnailId}`);
      }

      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Studios command error:", error);
      return interaction.editReply({
        embeds: [makeEmbed(t.studiosError[0], t.studiosError[1], 0xE74C3C, t.studiosError[2])]
      });
    }
  }

  if (command === "random") {
    await interaction.deferReply();

    try {
      const { response, data } = await fetchJson(
        `${API}/featured/projects/?limit=20&offset=0`
      );

      const projects = data?.projects || data?.results || [];

      if (!response.ok || !projects.length) {
        return interaction.editReply({
          embeds: [makeEmbed(t.randomError[0], t.randomError[1], 0xE74C3C, t.randomError[2])]
        });
      }

      const project = projects[Math.floor(Math.random() * projects.length)];
      const stats = project.stats || {};
      const projectName = safe(project.name, "Untitled Project");

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(t.random[0])
        .setDescription(`${t.random[1]}\n\n## ${projectName}`)
        .addFields(
          { name: "👤 Creator", value: safe(project.author?.username), inline: true },
          { name: "🆔 Project ID", value: safe(project.id), inline: true },
          { name: "👁️ Views", value: safe(stats.views, "0"), inline: true },
          { name: "🔥 Fires", value: safe(stats.fires, "0"), inline: true },
          { name: "🍴 Forks", value: safe(stats.forks, "0"), inline: true },
          { name: "🔗 Project", value: `[Open ${projectName}](${projectUrl(project.id)})`, inline: false }
        )
        .setFooter({ text: t.random[2] });

      if (project.id !== undefined && project.id !== null) {
        embed.setThumbnail(`${API}/projects/thumbnails/${project.id}`);
      }

      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Random command error:", error);
      return interaction.editReply({
        embeds: [makeEmbed(t.randomError[0], t.randomError[1], 0xE74C3C, t.randomError[2])]
      });
    }
  }

  if (command === "compare") {
    await interaction.deferReply();

    const id1 = interaction.options.getString("id1");
    const id2 = interaction.options.getString("id2");

    try {
      const firstResult = await fetchJson(
        `${API}/projects/${encodeURIComponent(id1)}`
      );

      if (!firstResult.response.ok || !firstResult.data?.project) {
        return interaction.editReply("❌ First project not found.");
      }

      const secondResult = await fetchJson(
        `${API}/projects/${encodeURIComponent(id2)}`
      );

      if (!secondResult.response.ok || !secondResult.data?.project) {
        return interaction.editReply("❌ Second project not found.");
      }

      const first = firstResult.data.project;
      const second = secondResult.data.project;
      const metrics = [
        ["👁️ Views", "views"],
        ["🔥 Fires", "fires"],
        ["🍴 Forks", "forks"]
      ];

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(t.compare[0])
        .setDescription(
          `${t.compare[1]}\n\n` +
          `**📁 ${safe(first.name)}**  vs.  **📁 ${safe(second.name)}**`
        )
        .setFooter({ text: t.compare[2] });

      for (const [label, key] of metrics) {
        const a = Number(first.stats?.[key] || 0);
        const b = Number(second.stats?.[key] || 0);
        const winner = a === b
          ? t.tie
          : a > b
            ? safe(first.name)
            : safe(second.name);

        embed.addFields({
          name: label,
          value:
            `**${safe(first.name)}** — ${a.toLocaleString()}\n` +
            `**${safe(second.name)}** — ${b.toLocaleString()}\n\n` +
            `🏆 **Winner:** ${winner}`,
          inline: true
        });
      }

      embed.addFields(
        {
          name: `📁 ${safe(first.name)}`,
          value:
            `**Creator:** ${safe(first.author?.username)}\n` +
            `**ID:** ${safe(first.id)}\n` +
            `[Open Project](${projectUrl(first.id)})`,
          inline: false
        },
        {
          name: `📁 ${safe(second.name)}`,
          value:
            `**Creator:** ${safe(second.author?.username)}\n` +
            `**ID:** ${safe(second.id)}\n` +
            `[Open Project](${projectUrl(second.id)})`,
          inline: false
        }
      );

      if (first.id !== undefined && first.id !== null) {
        embed.setThumbnail(`${API}/projects/thumbnails/${first.id}`);
      }

      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Compare command error:", error);
      return interaction.editReply("❌ Something went wrong while comparing projects.");
    }
  }

  if (command === "comments") {
    await interaction.deferReply();

    const type = interaction.options.getSubcommand();
    const id = interaction.options.getString("id");

    const endpoint = type === "project"
      ? `/projects/${encodeURIComponent(id)}/comments?limit=20`
      : type === "studio"
        ? `/studios/${encodeURIComponent(id)}/comments?limit=20`
        : `/users/${encodeURIComponent(id)}/comments?limit=20`;

    const detailsEndpoint = type === "project"
      ? `/projects/${encodeURIComponent(id)}`
      : type === "studio"
        ? `/studios/${encodeURIComponent(id)}`
        : `/users/${encodeURIComponent(id)}`;

    const typeLabels = {
      en: { project: "Project", user: "User", studio: "Studio" },
      es: { project: "Proyecto", user: "Usuario", studio: "Estudio" },
      ru: { project: "Проект", user: "Пользователь", studio: "Студия" }
    }[language] || { project: "Project", user: "User", studio: "Studio" };

    try {
      const [commentsResult, detailsResult] = await Promise.all([
        fetchJson(`${API}${endpoint}`),
        fetchJson(`${API}${detailsEndpoint}`)
      ]);
      const { response, data } = commentsResult;

      if (!response.ok) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              t.commentsError[0],
              `${t.commentsError[1]}\n\n**HTTP Status:** ${response.status}`,
              0xE74C3C,
              t.commentsError[2]
            )
          ]
        });
      }

      if (type === "project" && data?.enabled === false) {
        return interaction.editReply({
          embeds: [makeEmbed(t.commentsDisabled[0], t.commentsDisabled[1], 0xE74C3C, t.commentsDisabled[2])]
        });
      }

      const details = detailsResult.data?.[type] || {};
      const targetName = type === "project"
        ? safe(details.name, `ID ${id}`)
        : type === "user"
          ? safe(details.username, `ID ${id}`)
          : safe(details.name, `ID ${id}`);
      const comments = data?.comments || data?.results || [];
      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(`${t.comments[0]} • ${typeLabels[type]}: ${targetName}`)
        .setDescription(`**${t.comments[1]}:** ${data?.total ?? comments.length}`)
        .setFooter({ text: t.comments[3] });

      comments.slice(0, 3).forEach((comment, index) => {
        embed.addFields({
          name: `${index + 1}. ${safe(comment.author?.username)}`,
          value:
            `${safe(comment.content, "No comment text.")}\n\n` +
            `**${t.comments[2]}:** ${safe(comment.createdAt)}`,
          inline: false
        });
      });

      if (!comments.length) {
        embed.addFields({ name: "Comments", value: "No comments found." });
      }

      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("Comments command error:", error);
      return interaction.editReply({
        embeds: [makeEmbed(t.commentsError[0], t.commentsError[1], 0xE74C3C, t.commentsError[2])]
      });
    }
  }

  if (command === "rule") {
    const category = interaction.options.getString("category");
    const user = interaction.options.getUser("user");

    const rules = {
      swear: ["🤬 No Swearing", "Do not use swear words."],
      respect: ["🤝 Respect Everyone", "Be polite. Do not be aggressive or rude."],
      caps: ["🧢 No All Caps", "DO NOT USE CAPS LOCK TOO MUCH."],
      topic: ["🗣️ Stay On-Topic", "Chat in a topic that matches the topic of your message."],
      nsfw: ["🔞 No NSFW", "Do not send 18+ messages or NSFW content."],
      flood: ["🌊 No Flood", "Do not send messages that don't have any meaning (flood).\n\n**Exceptions:** <#1431615509333282826> and <#1431615463926009898>."],
      spam: ["🤪 No Spam", "Do not send a lot of messages in a short time (spam).\n\n**Exception:** <#1431615463926009898>."],
      secure: [
        "🚨 Stay Safe Online",
        "1. We will NEVER ask for your login or other sensitive information.\n" +
        "2. Do not expose user-sensitive information or try to find such information using Dash or on Dash Discord as that will get you banned.\n" +
        "3. Don’t inject javascript code directly into your browser as it could get you hacked.\n" +
        "4. Never share your password or login information with anyone."
      ],
      discordtos: ["✋ Follow Discord TOS", "Always follow Discord ToS to avoid getting banned on Discord, as it could restrict you on our server."],
      dashtos: ["✋ Follow Discord TOS", "Always follow Discord ToS to avoid getting banned on Discord, as it could restrict you on our server."],
      dashpp: ["✋ Follow Discord TOS", "Always follow Discord ToS to avoid getting banned on Discord, as it could restrict you on our server."]
    };

    if (!rules[category]) {
      return interaction.reply({
        embeds: [
          makeEmbed(
            "❌ Invalid Rule",
            "Choose a valid rule category.",
            0xE74C3C,
            "DashBlocks • Warning System"
          )
        ]
      });
    }

    if (user) {
      await interaction.channel.send({
        content: `⚠️ <@${user.id}>`,
        allowedMentions: { users: [user.id] }
      });
    }

    const embed = makeEmbed(
      rules[category][0],
      rules[category][1],
      0x3498DB,
      "DashBlocks • Warning System"
    );

    return interaction.reply({ embeds: [embed] });
  }

  if (command === "dstatus") {
    await interaction.deferReply();

    const uptime = client.uptime
      ? formatDuration(client.uptime)
      : "Unknown";

    let supabaseData = null;
    let supabaseStatus = 0;

    try {
      if (!SUPABASE_URL || !DASH_MONITOR_SECRET) {
        throw new Error("Monitoring configuration is missing.");
      }

      const result = await fetch(
        `${SUPABASE_URL}/functions/v1/monitor-status`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-dash-monitor-secret": DASH_MONITOR_SECRET
          },
          body: JSON.stringify({})
        }
      );

      supabaseStatus = result.status;

      if (result.ok) {
        supabaseData = await result.json();
      }
    } catch (error) {
      console.error("Supabase monitor error:", error.message);
    }

    const embed = new EmbedBuilder()
      .setColor(0x3498DB)
      .setTitle(
        language === "es"
          ? "🛠️ Dash • Estado del sistema"
          : language === "ru"
            ? "🛠️ Dash • Состояние системы"
            : "🛠️ Dash • System Status"
      )
      .setDescription(
        language === "es"
          ? "Informe general del estado de Dash, DashBlocks API y Supabase."
          : language === "ru"
            ? "Общий отчёт о состоянии Dash, API DashBlocks и Supabase."
            : "Combined health report for Dash, the DashBlocks API, and Supabase."
      )
      .addFields(
        {
          name: language === "es" ? "🤖 Tiempo activo del bot" : language === "ru" ? "🤖 Время работы бота" : "🤖 Bot Uptime",
          value: uptime,
          inline: true
        },
        {
          name: language === "es" ? "📡 Ping del bot" : language === "ru" ? "📡 Пинг бота" : "📡 Bot Ping",
          value: `${client.ws.ping} ms`,
          inline: true
        }
      );

    if (language === "en") {
      embed.addFields({
        name: "⏰ Bot Hosting Time Left",
        value: safe(process.env.HOSTING_EXPIRE_TIME, "Not provided"),
        inline: true
      });
    }

    if (supabaseData) {
      const serviceLabels = language === "es"
        ? ["Autenticación", "Base de datos", "REST API", "Tiempo real", "Almacenamiento"]
        : language === "ru"
          ? ["Аутентификация", "База данных", "REST API", "Realtime", "Хранилище"]
          : ["Authentication", "Database", "REST API", "Realtime", "Storage"];

      const healthyText = language === "es"
        ? ["🟢 Saludable", "🔴 No saludable"]
        : language === "ru"
          ? ["🟢 Работает", "🔴 Не работает"]
          : ["🟢 Healthy", "🔴 Unhealthy"];

      embed.addFields({
        name: language === "es" ? "🗄️ Estado de Supabase" : language === "ru" ? "🗄️ Состояние Supabase" : "🗄️ Supabase Status",
        value: supabaseData.healthy
          ? (language === "es" ? "🟢 Todos los sistemas funcionan" : language === "ru" ? "🟢 Все системы работают" : "🟢 All systems operational")
          : (language === "es" ? "🔴 Algunos servicios necesitan atención" : language === "ru" ? "🔴 Некоторые службы требуют внимания" : "🔴 Some services need attention"),
        inline: false
      });

      (supabaseData.services || []).slice(0, 5).forEach((service, index) => {
        embed.addFields({
          name: serviceLabels[index] || `Service ${index + 1}`,
          value: service.healthy ? healthyText[0] : healthyText[1],
          inline: true
        });
      });

      embed.addFields(
        {
          name: language === "es" ? "📊 Referencia del proyecto" : language === "ru" ? "📊 Проект" : "📊 Project Reference",
          value: safe(supabaseData.project),
          inline: false
        },
        {
          name: language === "es" ? "🕒 Última comprobación" : language === "ru" ? "🕒 Последняя проверка" : "🕒 Last Checked",
          value: safe(supabaseData.checked_at),
          inline: false
        }
      );
    } else {
      embed.addFields({
        name: language === "es" ? "🗄️ Estado de Supabase" : language === "ru" ? "🗄️ Состояние Supabase" : "🗄️ Supabase Status",
        value: `🔴 ${language === "es" ? "Error de monitoreo" : language === "ru" ? "Ошибка мониторинга" : "Monitoring failed"} • HTTP ${supabaseStatus || "Unavailable"}`,
        inline: false
      });
    }

    let apiStatus = 0;

    try {
      const apiResponse = await fetch(`${API}/projects/latest`);
      apiStatus = apiResponse.status;
    } catch (error) {
      console.error("DashBlocks API monitor error:", error.message);
    }

    let apiLabel;

    if (apiStatus === 200) {
      apiLabel = language === "es"
        ? "🟢 En línea • HTTP 200"
        : language === "ru"
          ? "🟢 В сети • HTTP 200"
          : "🟢 Online • HTTP 200";
    } else if (apiStatus === 429) {
      apiLabel = language === "es"
        ? "🟡 Responde, pero tiene límite de solicitudes • HTTP 429"
        : language === "ru"
          ? "🟡 Отвечает, но ограничивает запросы • HTTP 429"
          : "🟡 Responding but rate-limited • HTTP 429";
    } else {
      apiLabel = language === "es"
        ? `⚠️ Solicitud fallida • HTTP ${apiStatus || "Unavailable"}`
        : language === "ru"
          ? `⚠️ Ошибка запроса • HTTP ${apiStatus || "Unavailable"}`
          : `⚠️ Request unsuccessful • HTTP ${apiStatus || "Unavailable"}`;
    }

    embed.addFields(
      {
        name: language === "es" ? "🌐 API de DashBlocks" : language === "ru" ? "🌐 API DashBlocks" : "🌐 DashBlocks API",
        value: apiLabel,
        inline: true
      },
      {
        name: language === "es" ? "🔗 Endpoint de la API" : language === "ru" ? "🔗 Конечная точка API" : "🔗 API Endpoint",
        value: `${API}/projects/latest`,
        inline: false
      }
    );

    embed.setFooter({
      text: language === "es"
        ? "Dash • Monitor del sistema"
        : language === "ru"
          ? "Dash • Монитор системы"
          : "Dash • System Monitor"
    });

    return interaction.editReply({ embeds: [embed] });
  }
});

// --------------------------------------------------
// GLOBAL BLACKLIST COMMAND
// --------------------------------------------------

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "dblacklist") return;

  if (interaction.user.id !== OWNER_ID) {
    return interaction.reply({
      embeds: [
        makeEmbed(
          "⛔ Access Denied",
          "Only the bot owner can manage the global blacklist.",
          0xE74C3C
        )
      ],
      ephemeral: true
    });
  }

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "list") {
    const list = userData.banList.length
      ? userData.banList.map(id => `• ${id}`).join("\n")
      : "No users are currently blacklisted.";

    return interaction.reply({
      embeds: [
        makeEmbed(
          "📋 Global Blacklist",
          `**Blacklisted user IDs:**\n${list}`,
          0x3498DB
        )
      ],
      ephemeral: true
    });
  }

  const id = interaction.options.getString("user_id");

  if (!/^\d{17,20}$/.test(id)) {
    return interaction.reply({
      embeds: [
        makeEmbed(
          "❌ Invalid Usage",
          "Please provide a valid Discord user ID.",
          0xE74C3C
        )
      ],
      ephemeral: true
    });
  }

  if (subcommand === "add") {
    if (isBlacklisted(id)) {
      return interaction.reply({
        content: "❌ That user is already blacklisted.",
        ephemeral: true
      });
    }

    userData.banList.push(id);

    if (!saveUserData()) {
      userData.banList = userData.banList.filter(userId => userId !== id);
      return interaction.reply({
        content: "❌ Could not save the blacklist.",
        ephemeral: true
      });
    }

    return interaction.reply({
      embeds: [
        makeEmbed(
          "✅ User Blacklisted",
          `<@${id}> has been added.`,
          0x3498DB
        )
      ]
    });
  }

  if (subcommand === "remove") {
    if (!isBlacklisted(id)) {
      return interaction.reply({
        content: "❌ That user is not blacklisted.",
        ephemeral: true
      });
    }

    userData.banList = userData.banList.filter(userId => userId !== id);

    if (!saveUserData()) {
      return interaction.reply({
        content: "❌ Could not save the blacklist.",
        ephemeral: true
      });
    }

    return interaction.reply({
      embeds: [
        makeEmbed(
          "✅ User Removed",
          `<@${id}> has been removed.`,
          0x3498DB
        )
      ]
    });
  }
});


// --------------------------------------------------
// SCHEDULE MANAGEMENT
// --------------------------------------------------

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "schedule") return;

  if (await checkBlacklist(interaction)) return;

  if (!interaction.guildId) {
    return interaction.reply({
      content: "This command can only be used in a server.",
      ephemeral: true
    });
  }

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({
      content: "You need the Manage Server permission to use this command.",
      ephemeral: true
    });
  }

  if (!SUPABASE_URL || !DASH_MANAGE_SECRET) {
    return interaction.reply({
      content: "❌ Schedule management is not configured. Please contact the bot owner.",
      ephemeral: true
    });
  }

  const subcommand = interaction.options.getSubcommand();
  const guildId = interaction.guildId;
  const scheduleId = interaction.options.getString("schedule_id");

  const sendScheduleRequest = async body => {
    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/manage-schedules`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-dash-secret": DASH_MANAGE_SECRET
        },
        body: JSON.stringify(body)
      }
    );

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    return { response, data };
  };

  const apiError = data =>
    typeof data?.error === "string" && data.error.trim()
      ? data.error
      : "The schedule service returned an unexpected response.";

  await interaction.deferReply({ ephemeral: true });

  try {
    if (subcommand === "create") {
      const channel = interaction.options.getChannel("channel");
      const interval = interaction.options.getInteger("interval");
      const messageContent = interaction.options.getString("message")?.trim();

      // Validate the selected channel without relying on a single Discord.js property.
      const channelGuildId = channel?.guildId ?? channel?.guild?.id ?? null;
      const cachedGuildChannel = Boolean(
        channel && interaction.guild?.channels?.cache?.has(channel.id)
      );
      const belongsToThisServer = Boolean(
        channel && (channelGuildId === guildId || cachedGuildChannel)
      );
      const isSupportedTextChannel = Boolean(
        channel && (
          channel.type === ChannelType.GuildText ||
          channel.type === ChannelType.GuildAnnouncement ||
          (typeof channel.isTextBased === "function" && channel.isTextBased() &&
           typeof channel.isSendable === "function" && channel.isSendable())
        )
      );

      if (!channel || !belongsToThisServer || !isSupportedTextChannel) {
        console.warn("Schedule channel validation failed:", {
          channelId: channel?.id ?? null,
          channelGuildId,
          guildId,
          channelType: channel?.type ?? null,
          cachedGuildChannel
        });
        return interaction.editReply(
          "❌ Please select a sendable text channel from this server. If you selected one, check the console for 'Schedule channel validation failed'."
        );
      }

      if (!messageContent) {
        return interaction.editReply("❌ The scheduled message cannot be empty.");
      }

      if (!Number.isInteger(interval) || interval < 60 || interval > 31536000) {
        return interaction.editReply("❌ The interval must be between 60 and 31,536,000 seconds.");
      }

      const { response, data } = await sendScheduleRequest({
        action: "create",
        guild_id: guildId,
        channel_id: channel.id,
        interval_seconds: interval,
        message_content: messageContent
      });

      if (response.ok) {
        const schedule = data?.schedule || data;
        const id = schedule?.id ?? data?.schedule_id ?? "Unknown";

        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x3498DB)
              .setTitle("✅ Schedule Created")
              .setDescription("Your scheduled message has been created successfully!")
              .addFields(
                { name: "Channel", value: `${channel}`, inline: true },
                { name: "Interval", value: `${interval} seconds`, inline: true },
                { name: "Schedule ID", value: String(id), inline: false }
              )
              .setFooter({ text: "Dash • Scheduled Messages" })
          ]
        });
      }

      if (response.status === 409) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Schedule Limit Reached",
              apiError(data),
              0xE74C3C,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      return interaction.editReply({
        embeds: [
          makeEmbed(
            "❌ Schedule Creation Failed",
            `**HTTP Status:** ${response.status}\n**API Error:** ${apiError(data)}`,
            0xE74C3C,
            "Dash • Scheduled Messages"
          )
        ]
      });
    }

    if (subcommand === "list") {
      const { response, data } = await sendScheduleRequest({
        action: "list",
        guild_id: guildId
      });

      if (!response.ok) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Schedule Lookup Failed",
              `**HTTP Status:** ${response.status}\n**API Error:** ${apiError(data)}`,
              0xE74C3C,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      const schedules = Array.isArray(data?.schedules)
        ? data.schedules
        : Array.isArray(data?.results)
          ? data.results
          : [];

      const count = Number.isFinite(Number(data?.count))
        ? Number(data.count)
        : schedules.length;

      if (count === 0 || schedules.length === 0) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "📋 Dash • Server Schedules",
              "This server doesn't have any scheduled messages yet.",
              0x3498DB,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle("📋 Dash • Server Schedules")
        .setDescription(`**Total schedules:** ${count}`)
        .setFooter({ text: "Dash • Scheduled Messages" });

      schedules.slice(0, 2).forEach((schedule, index) => {
        const channelId = schedule.channel_id || schedule.channelId;
        const messageText = String(
          schedule.message_content ?? schedule.message ?? "No message provided."
        ).slice(0, 900);
        const intervalSeconds =
          schedule.interval_seconds ?? schedule.intervalSeconds ?? "Unknown";
        const enabled = schedule.enabled === false ? "⏸️ Paused" : "▶️ Active";

        embed.addFields({
          name: `${index + 1}. Schedule ${schedule.id ?? "Unknown"}`,
          value:
            `**Channel:** ${channelId ? `<#${channelId}>` : "Unknown"}\n` +
            `**Message:** ${messageText}\n` +
            `**Interval:** ${intervalSeconds} seconds\n` +
            `**Status:** ${enabled}`,
          inline: false
        });
      });

      return interaction.editReply({ embeds: [embed] });
    }

    if (subcommand === "pause") {
      const { response, data } = await sendScheduleRequest({
        action: "pause",
        guild_id: guildId,
        schedule_id: scheduleId
      });

      if (response.ok) {
        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x3498DB)
              .setTitle("⏸️ Schedule Paused")
              .setDescription("The scheduled message has been paused successfully.")
              .addFields({ name: "Schedule ID", value: scheduleId })
              .setFooter({ text: "Dash • Scheduled Messages" })
          ]
        });
      }

      if (response.status === 404) {
        return interaction.editReply("❌ Schedule not found in this server.");
      }

      return interaction.editReply({
        embeds: [
          makeEmbed(
            "❌ Pause Failed",
            `**HTTP Status:** ${response.status}\n**API Error:** ${apiError(data)}`,
            0xE74C3C,
            "Dash • Scheduled Messages"
          )
        ]
      });
    }

    if (subcommand === "resume") {
      const { response, data } = await sendScheduleRequest({
        action: "resume",
        guild_id: guildId,
        schedule_id: scheduleId
      });

      if (response.ok) {
        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x3498DB)
              .setTitle("▶️ Schedule Resumed")
              .setDescription("Your scheduled message has been reactivated successfully!")
              .addFields(
                { name: "Schedule ID", value: scheduleId, inline: true },
                { name: "Next Run", value: "Approximately 1 minute", inline: true }
              )
              .setFooter({ text: "Dash • Scheduled Messages" })
          ]
        });
      }

      if (response.status === 409) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Schedule Limit Reached",
              apiError(data),
              0xE74C3C,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      if (response.status === 404) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Schedule Not Found",
              "That schedule doesn't exist in this server.",
              0xE74C3C,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      return interaction.editReply({
        embeds: [
          makeEmbed(
            "❌ Resume Failed",
            `**HTTP Status:** ${response.status}\n**API Error:** ${apiError(data)}`,
            0xE74C3C,
            "Dash • Scheduled Messages"
          )
        ]
      });
    }

    if (subcommand === "edit") {
      const editType = interaction.options.getString("type");
      const body = {
        action: "edit",
        guild_id: guildId,
        schedule_id: scheduleId
      };

      if (editType === "message") {
        const messageContent = interaction.options.getString("message")?.trim();

        if (!messageContent) {
          return interaction.editReply("❌ Please provide a non-empty new message.");
        }

        body.message_content = messageContent;
      } else if (editType === "interval") {
        const interval = interaction.options.getInteger("interval");

        if (!Number.isInteger(interval) || interval < 60 || interval > 31536000) {
          return interaction.editReply("❌ The interval must be between 60 and 31,536,000 seconds.");
        }

        body.interval_seconds = interval;
      } else {
        return interaction.editReply("❌ Choose either Message or Interval to edit.");
      }

      const { response, data } = await sendScheduleRequest(body);

      if (response.ok) {
        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x3498DB)
              .setTitle("✏️ Schedule Updated")
              .setDescription("Your scheduled message has been updated successfully!")
              .addFields({ name: "Schedule ID", value: scheduleId })
              .setFooter({ text: "Dash • Scheduled Messages" })
          ]
        });
      }

      if (response.status === 404) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Schedule Not Found",
              "That schedule doesn't exist in this server.",
              0xE74C3C,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      return interaction.editReply({
        embeds: [
          makeEmbed(
            "❌ Edit Failed",
            `**HTTP Status:** ${response.status}\n**API Error:** ${apiError(data)}`,
            0xE74C3C,
            "Dash • Scheduled Messages"
          )
        ]
      });
    }

    if (subcommand === "delete") {
      const { response, data } = await sendScheduleRequest({
        action: "delete",
        guild_id: guildId,
        schedule_id: scheduleId
      });

      if (response.ok) {
        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x3498DB)
              .setTitle("🗑️ Schedule Deleted")
              .setDescription("The scheduled message has been permanently deleted.")
              .addFields({ name: "Schedule ID", value: scheduleId })
              .setFooter({ text: "Dash • Scheduled Messages" })
          ]
        });
      }

      if (response.status === 404) {
        return interaction.editReply({
          embeds: [
            makeEmbed(
              "❌ Schedule Not Found",
              "That schedule doesn't exist in this server.",
              0xE74C3C,
              "Dash • Scheduled Messages"
            )
          ]
        });
      }

      return interaction.editReply({
        embeds: [
          makeEmbed(
            "❌ Delete Failed",
            `**HTTP Status:** ${response.status}\n**API Error:** ${apiError(data)}`,
            0xE74C3C,
            "Dash • Scheduled Messages"
          )
        ]
      });
    }
  } catch (error) {
    console.error("Schedule command error:", error);

    const payload = {
      content: "❌ Something went wrong while managing scheduled messages.",
      ephemeral: true
    };

    if (interaction.deferred || interaction.replied) {
      return interaction.editReply(payload);
    }

    return interaction.reply(payload);
  }
});

// --------------------------------------------------
// AUDIO COMMAND
// --------------------------------------------------

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "mysteryrule") return;

  if (await checkBlacklist(interaction)) return;

  try {
    const audioFile = new AttachmentBuilder(
      path.join(__dirname, "Zero_Margin_for_Error.mp3"),
      { name: "Zero_Margin_for_Error.mp3" }
    );

    await interaction.reply({ files: [audioFile] });
  } catch (error) {
    console.error("Dash audio error:", error);

    const payload = {
      content: "❌ Could not send.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(payload);
    } else {
      await interaction.reply(payload);
    }
  }
});

// --------------------------------------------------
// MESSAGE MONITORING AND AUTOMATIC LINK PREVIEWS
// --------------------------------------------------

client.on("messageCreate", async message => {
  if (message.author.bot) return;
  if (!message.guild) return;

  const settings = getGuildSettings(message.guild.id);

  const inviteMatch = message.content.match(
    /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/[A-Za-z0-9-]+|discord(?:app)?\.com\/invite\/[A-Za-z0-9-]+)/i
  );

  if (
    settings.enabled &&
    inviteMatch &&
    message.channel.id !== settings.exemptChannelId
  ) {
    try {
      await message.delete();

      console.log(
        `Deleted Discord invite in ${message.guild.name} (#${message.channel.name}).`
      );

      await message.channel.send({
        content:
          `⚠️ <@${message.author.id}>, your message was removed because Discord server invites are not allowed in this channel. Please use the designated invite-sharing channel if there is one at this time.`,
        allowedMentions: {
          users: [message.author.id]
        }
      });

      console.log(`Invite warning sent to ${message.author.tag}.`);
    } catch (error) {
      console.error("Invite moderation error:", error.message);
    }

    return;
  }

  const projectMatch = message.content.match(
    /https?:\/\/(?:www\.)?dashblocks\.org\/(?:scratch-gui\/)?(?:editor(?:\.html)?)?#([A-Za-z0-9_-]+)(?![A-Za-z0-9_-])/i
  );

  const userMatch = message.content.match(
    /https?:\/\/(?:www\.)?dashblocks\.org\/(?:scratch-gui\/)?user(?:\.html)?#([A-Za-z0-9_-]+)(?![A-Za-z0-9_-])/i
  );

  const studioMatch = message.content.match(
    /https?:\/\/(?:www\.)?dashblocks\.org\/(?:scratch-gui\/)?studio(?:\.html)?#([A-Za-z0-9_-]+)(?![A-Za-z0-9_-])/i
  );

  try {
    if (studioMatch) {
      const studioId = studioMatch[1];

      const { response, data } = await fetchJson(
        `${API}/studios/${encodeURIComponent(studioId)}`
      );

      if (!response.ok || !data?.studio) return;

      const studio = data.studio;

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(`🏢 ${studio.name || "Untitled Studio"}`)
        .setURL(`https://dashblocks.org/studio#${studio.id}`)
        .setDescription(
          String(studio.description || "No description provided.").slice(0, 4000)
        )
        .addFields(
          { name: "Owner", value: studio.owner?.username || "Unknown", inline: true },
          { name: "Owner Role", value: studio.owner?.role || "Member", inline: true },
          { name: "Projects", value: String(studio.projectsCount ?? 0), inline: true },
          {
            name: "Owner Followers",
            value: String(studio.owner?.profile?.stats?.followers ?? 0),
            inline: true
          }
        )
        .setFooter({ text: "Dash • Automatic Studio Preview" });

      await message.reply({ embeds: [embed] });
      return;
    }

    if (userMatch) {
      const userId = userMatch[1];

      const { response, data } = await fetchJson(
        `${API}/users/${encodeURIComponent(userId)}`
      );

      if (!response.ok || !data?.user) return;

      const user = data.user;
      const stats = user.profile?.stats ?? {};

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(`👤 ${user.username || "Unknown User"}`)
        .setURL(userUrl(user.id))
        .setDescription(
          String(user.profile?.description || "No description provided.").slice(0, 4000)
        )
        .addFields(
          { name: "Role", value: user.role || "Member", inline: true },
          { name: "Projects", value: String(stats.projects ?? 0), inline: true },
          { name: "Followers", value: String(stats.followers ?? 0), inline: true },
          { name: "Following", value: String(stats.following ?? 0), inline: true },
          { name: "Studios", value: String(stats.studios ?? 0), inline: true }
        )
        .setFooter({ text: "Dash • Automatic User Preview" });

      if (user.profile?.avatarId) {
        embed.setThumbnail(`${API}/users/avatars/${user.profile.avatarId}`);
      }

      await message.reply({ embeds: [embed] });
      return;
    }

    if (projectMatch) {
      const projectId = projectMatch[1];

      const { response, data } = await fetchJson(
        `${API}/projects/${encodeURIComponent(projectId)}`
      );

      if (!response.ok || !data?.project) return;

      const project = data.project;

      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setTitle(`📁 ${project.name || "Untitled Project"}`)
        .setURL(projectUrl(project.id))
        .setDescription(
          String(project.description || "No description provided.").slice(0, 4000)
        )
        .addFields(
          { name: "Creator", value: project.author?.username || "Unknown", inline: true },
          { name: "Views", value: String(project.stats?.views ?? 0), inline: true },
          { name: "Fires", value: String(project.stats?.fires ?? 0), inline: true },
          { name: "Forks", value: String(project.stats?.forks ?? 0), inline: true },
          { name: "Studios", value: String(project.stats?.studios ?? 0), inline: true }
        )
        .setFooter({ text: "Dash • Automatic Link Preview" });

      if (project.id !== undefined) {
        embed.setThumbnail(`${API}/projects/thumbnails/${project.id}`);
      }

      await message.reply({ embeds: [embed] });
    }
  } catch (error) {
    console.error("Link preview error:", error);
  }
});

// --------------------------------------------------
// UTILITIES
// --------------------------------------------------

function formatDuration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  return `${days}d ${hours}h ${minutes}m ${remainingSeconds}s`;
}

// --------------------------------------------------
// LOGIN
// --------------------------------------------------

client.login(process.env.DISCORD_TOKEN);
