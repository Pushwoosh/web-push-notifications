/* eslint-disable no-undef */

import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

import { CleanWebpackPlugin } from 'clean-webpack-plugin';
import HtmlWebpackPlugin from 'html-webpack-plugin';
import TerserPlugin from 'terser-webpack-plugin';
import webpack from 'webpack';
import { merge } from 'webpack-merge';

import config from './config/configBuilder.mjs';
import { stringifyObjectValues } from './config/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const isProduction = process.env.NODE_ENV === 'production';

const definesCommon = {
  __VERSION__: require('./package.json').version,
  __SDK_PATH__: isProduction ? 'https://cdn.pushwoosh.com/webpush/v3/' : '',
};

const devServer = {
  host: 'localhost',
  port: 8003,
};

if (config.ssl && config.ssl.key && config.ssl.cert) {
  devServer.server = {
    type: 'https',
    options: {
      key: fs.readFileSync(config.ssl.key),
      cert: fs.readFileSync(config.ssl.cert),
    },
  };
}

class RemoveUnusedTypesPlugin {
  apply(compiler) {
    compiler.hooks.done.tap('RemoveUnusedTypesPlugin', () => {
      const outputPath = compiler.options.output.path;
      console.log(`Cleaning up unused types in ${outputPath}`);

      // Get all .d.ts files in outputPath
      const files = fs.readdirSync(outputPath);
      files.forEach((file) => {
        if (file.endsWith('.d.ts')) {
          const base = file.slice(0, -5); // remove .d.ts
          const jsFile = base + '.js';
          if (!files.includes(jsFile)) {
            // Delete .d.ts if no .js with same name
            fs.unlinkSync(path.join(outputPath, file));
            console.log(`Deleted unused type: ${file}`);
          }
        }
      });
    });
  }
}

// Only the npm build ships types: ts-loader writes them to tsconfig outDir (output/npm),
// so cdn/zip emitting them too races RemoveUnusedTypesPlugin there.
const tsRule = (declaration) => ({
  test: /\.tsx?$/,
  use: {
    loader: 'ts-loader',
    options: {
      compilerOptions: { declaration },
    },
  },
  exclude: /node_modules/,
});

const commonConfig = {
  mode: isProduction ? 'production' : 'development',
  devtool: 'source-map',

  resolve: {
    extensions: ['.tsx', '.ts', '.js', '.json', '.html'],
    alias: {
      react: 'preact/compat',
      'react-dom/test-utils': 'preact/test-utils',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
    },
  },

  module: {
    rules: [
      {
        test: /\.js$/,
        use: 'babel-loader',
        exclude: /node_modules\/.*/,
      },
      {
        test: /\.css$/,
        type: 'asset/source',
      },
    ],
  },

  optimization: {
    minimize: isProduction,
    minimizer: [new TerserPlugin()],
  },
};

function createWebConfig(name) {
  return merge(commonConfig, {
    name: name,

    module: {
      rules: [tsRule(false)],
    },

    entry: {
      'pushwoosh-web-notifications': './src/pushwoosh-web-notifications.ts',
      'pushwoosh-service-worker': './src/service-worker.ts',

      'pushwoosh-widget-inbox': './src/pushwoosh-widget-inbox.ts',
      'pushwoosh-widget-subscribe-popup': './src/pushwoosh-widget-subscribe-popup.ts',
      'pushwoosh-widget-subscription-button': './src/pushwoosh-widget-subscription-button.ts',
      'pushwoosh-widget-subscription-prompt': './src/pushwoosh-widget-subscription-prompt.ts',
      'pushwoosh-widget-subscription': './src/pushwoosh-widget-subscription.ts',
      'pushwoosh-widget-web-popups': './src/pushwoosh-widget-web-popups.ts',
      'pushwoosh-widget-recommendations': './src/pushwoosh-widget-recommendations.ts',
      'pushwoosh-widget-element-picker': './src/pushwoosh-widget-element-picker.ts',
    },

    output: {
      path: path.join(__dirname, `output/${name}`),
      filename: `[name].${isProduction ? '' : 'uncompress.'}js`,
      globalObject: 'this',
    },

    plugins: [
      new CleanWebpackPlugin(),
      new webpack.DefinePlugin(stringifyObjectValues({
        ...definesCommon,
        __OUTPUT__: name,
      })),
      !isProduction && new HtmlWebpackPlugin({
        inject: true,
        template: 'develop/index.html',
        externals: {
          initParams: JSON.stringify(config.initParams),
        },
        chunks: ['pushwoosh-web-notifications'],
        minify: false,
      }),
    ].filter(Boolean),

    devServer,
  });
}

// The consumer's bundler resolves preact once for all widgets instead of each UMD file inlining a copy.
const preactExternal = (request, root) => ({
  commonjs: request, commonjs2: request, amd: request, root,
});
// Roots are preact's own UMD globals.
const preactCompatExternal = preactExternal('preact/compat', 'preactCompat');
const preactJsxRuntimeExternal = preactExternal('preact/jsx-runtime', 'jsxRuntime');

const npmConfig = merge(commonConfig, {
  name: 'npm',

  module: {
    rules: [tsRule(isProduction)],
  },

  externals: {
    preact: preactExternal('preact', 'preact'),
    'preact/hooks': preactExternal('preact/hooks', 'preactHooks'),
    'preact/compat': preactCompatExternal,
    'preact/jsx-runtime': preactJsxRuntimeExternal,
    react: preactCompatExternal,
    'react-dom': preactCompatExternal,
    'react/jsx-runtime': preactJsxRuntimeExternal,
  },

  entry: {
    npm: './src/npm.ts',
    'service-worker': './src/service-worker.ts',

    'widget-inbox': './src/widget-inbox.ts',
    'widget-subscribe-popup': './src/widget-subscribe-popup.ts',
    'widget-subscription-button': './src/widget-subscription-button.ts',
    'widget-subscription-prompt': './src/widget-subscription-prompt.ts',
    'widget-subscription': './src/widget-subscription.ts',
    'widget-web-popups': './src/widget-web-popups.ts',
    'widget-recommendations': './src/widget-recommendations.ts',
  },

  output: {
    path: path.join(__dirname, 'output/npm'),
    filename: '[name].js',
    libraryTarget: 'umd',
    globalObject: 'this', // service worker self
  },

  plugins: [
    new CleanWebpackPlugin(),
    new webpack.DefinePlugin(stringifyObjectValues(definesCommon)),
    new RemoveUnusedTypesPlugin(),
  ],
});

export default [
  createWebConfig('cdn'),
  createWebConfig('zip'),
  npmConfig,
];
