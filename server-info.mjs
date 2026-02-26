import { Client, GatewayIntentBits, EmbedBuilder } from "discord.js";
import { config } from "dotenv";
import { GameDig } from "gamedig";
import fetch from "node-fetch";

config();

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
});

const CHANNEL_ID = process.env.CHANNEL_ID;
const TOKEN = process.env.DISCORD_TOKEN;

let statusMessage;

const UPDATE_INTERVAL = 60 * 1000; // 60 seconds between updates
const RETRY_DELAY = 15 * 1000;    // 15 seconds between connection retries

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Load and parse KSF map data from external source
async function loadMapData() {
  try {
    const response = await fetch("https://amongus.nyc/static/KSFmaps.txt");
    const text = await response.text();

    // Convert to a usable array of objects
    const lines = text.trim().split("\n").slice(1); // Skip header
    const mapData = {};

    for (const line of lines) {
      const [id, date, map, tier, type, stages, bonuses] = line.split(",");

      mapData[map.toLowerCase()] = {
        tier,
        type,
        stages,
        bonuses,
      };
    }

    return mapData;
  } catch (error) {
    console.error("❌ Failed to load KSF map data:", error);
    return {};
  }
}

// Query the CS server, retrying indefinitely until it succeeds
async function queryServerWithRetry() {
  while (true) {
    try {
      const state = await GameDig.query({
        type: "css",
        host: "139.84.234.133",
        port: 27050,
        maxAttempts: 3,
        socketTimeout: 5000,
        attemptTimeout: 5000,
      });
      return state;
    } catch (err) {
      console.error(`❌ Failed to query CS server, retrying in ${RETRY_DELAY / 1000}s...`, err.message);
      await sleep(RETRY_DELAY);
    }
  }
}

async function updateServerStatus() {
  try {
    const state = await queryServerWithRetry();
    const mapData = await loadMapData();
    const mapInfo = mapData[state.map.toLowerCase()] || null;

    const embed = new EmbedBuilder()
      .setTitle("ZA Surfers")
      .setAuthor({
        name: "buhsurfs",
        iconURL: "https://i.imgur.com/9pjkX8U.jpeg",
        url: "https://steamcommunity.com/id/yikelsz/",
      })
      .setColor("DarkGreen")
      .setImage("https://ksf.surf/images/" + state.map + ".jpg")
      .setThumbnail("https://i.imgur.com/aZYnOGV.png")
      .addFields(
        { name: "Map", value: state.map, inline: true },
        { name: "Players", value: `${state.players.length}/20`, inline: true },
      )
      .setTimestamp()
      .setFooter({ text: `Connect: 139.84.234.133:27050` });

    if (mapInfo) {
      embed.addFields({
        name: "Map Info",
        value: `**Tier**: ${mapInfo.tier}\n**Type**: ${mapInfo.type}\n**Stages**: ${mapInfo.stages}\n**Bonuses**: ${mapInfo.bonuses}`,
        inline: false,
      });
    } else {
      embed.addFields({
        name: "Map Info",
        value: "No info found for this map in KSF database.",
        inline: false,
      });
    }

    if (state.players.length > 0) {
      const players = state.players
        .map(
          (p) =>
            `• ${p.name || "Unnamed"}${p.score !== undefined ? ` - Score: ${p.score}` : ""}`,
        )
        .slice(0, 20);

      embed.addFields({ name: "Players Online", value: players.join("\n") });
    } else {
      embed.addFields({
        name: "Players Online",
        value: "No players currently online",
      });
    }

    const channel = await client.channels.fetch(CHANNEL_ID);
    if (!statusMessage) {
      statusMessage = await channel.send({ embeds: [embed] });
    } else {
      await statusMessage.edit({ embeds: [embed] });
    }
  } catch (err) {
    console.error("❌ Error updating server status:", err);
  } finally {
    // Schedule the next update only after this one fully completes,
    // preventing overlapping calls if a query takes a long time.
    setTimeout(updateServerStatus, UPDATE_INTERVAL);
  }
}

// Login to Discord with infinite retry so startup network issues are handled
async function loginWithRetry() {
  while (true) {
    try {
      await client.login(TOKEN);
      return;
    } catch (err) {
      console.error(`❌ Failed to login to Discord, retrying in ${RETRY_DELAY / 1000}s...`, err.message);
      await sleep(RETRY_DELAY);
    }
  }
}

client.once("ready", () => {
  console.log(`✅ Logged in as ${client.user.tag}!`);
  // Wait 10 seconds before the first check to allow network stack to settle
  setTimeout(updateServerStatus, 10000);
});

client.on("error", (err) => {
  console.error("❌ Discord client error:", err);
});

loginWithRetry();
