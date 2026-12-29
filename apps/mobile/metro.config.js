const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const root = path.resolve(__dirname, "../..");
// The app shares two files with the server and the website, so neither side can drift.
config.watchFolders = [path.join(root, "content"), path.join(root, "supabase/functions/_shared")];
module.exports = config;
