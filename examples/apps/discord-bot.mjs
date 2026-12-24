// A Discord bot with two slash commands: /roll 2d6 and /pick a, b, c.
// Each answer carries the proof link, so the channel can check the result.
//
//   npm install qrandom-org discord.js
//   node discord-bot.mjs
//
// Environment: QRANDOM_KEY (your API key), DISCORD_TOKEN (the bot token) and
// DISCORD_APP_ID (the application id). The bot needs no special permissions.
import { Client, Events, GatewayIntentBits, REST, Routes, SlashCommandBuilder } from 'discord.js';
import { QRandom, QRandomError } from 'qrandom-org';

const q = new QRandom();

const commands = [
  new SlashCommandBuilder().setName('roll').setDescription('Roll dice from a quantum source')
    .addStringOption(o => o.setName('dice').setDescription('Dice such as 2d6 or 1d20+2d6').setRequired(true)),
  new SlashCommandBuilder().setName('pick').setDescription('Pick one from a list')
    .addStringOption(o => o.setName('options').setDescription('Options separated by commas').setRequired(true)),
].map(c => c.toJSON());

await new REST().setToken(process.env.DISCORD_TOKEN).put(Routes.applicationCommands(process.env.DISCORD_APP_ID), { body: commands });

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  await interaction.deferReply();
  try {
    if (interaction.commandName === 'roll') {
      const draw = await q.dice(interaction.options.getString('dice'));
      const rolls = draw.result.rolls.map(group => group.join(', ')).join(' + ');
      await interaction.editReply(`**${draw.result.total}** (${rolls})\nProof: ${draw.proofUrl}`);
    } else if (interaction.commandName === 'pick') {
      const options = interaction.options.getString('options').split(',').map(s => s.trim()).filter(Boolean);
      const draw = await q.pick(options);
      await interaction.editReply(`**${draw.result[0]}**\nProof: ${draw.proofUrl}`);
    }
  } catch (e) {
    // QRandomError carries the API's own message, such as a bad dice notation or the daily limit
    await interaction.editReply(e instanceof QRandomError ? e.message : 'Something went wrong.');
  }
});

await client.login(process.env.DISCORD_TOKEN);
