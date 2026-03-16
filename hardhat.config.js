require("@nomicfoundation/hardhat-toolbox");
require("@parity/hardhat-polkadot");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  resolc: {
    compiler: "npm:@parity/resolc",
    settings: {},
  },
  networks: {
    hardhat: {
      polkadot: true,
    },
    polkadotTestnet: {
      polkadot: true,
      url: "https://eth-rpc-testnet.polkadot.io/",
      chainId: 420420417,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
    polkadotMainnet: {
      polkadot: true,
      url: "https://eth-rpc.polkadot.io/",
      chainId: 420420419,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
  },
};
