const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const Canvas = require("@napi-rs/canvas");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("canva")
        .setDescription("Test canva"),

    async execute(interaction) {
        const canvas = Canvas.createCanvas(700, 250);
        const ctx = canvas.getContext("2d");
        const background = await Canvas.loadImage("https://files.enzorv.dev/k1_La0-qcD8MAWzOiSh1gA.jpg");

        ctx.drawImage(background, 0, 0, canvas.width, canvas.height);

        const attachment = new AttachmentBuilder(await canvas.encode("png"), { name: "profile-image.png" });

        await interaction.reply({ files: [attachment] });
    }
}