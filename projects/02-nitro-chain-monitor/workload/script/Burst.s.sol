// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {Counter} from "../src/Counter.sol";

contract Burst is Script {
    function run() external {
        uint256 privateKey = vm.envUint("PRIVATE_KEY");

        // Default to 80 transactions if TX_COUNT is not set
        uint256 txCount = vm.envOr("TX_COUNT", uint256(80));

        vm.startBroadcast(privateKey);

        Counter counter = new Counter();

        for (uint256 i = 0; i < txCount; i++) {
            counter.increment();
        }

        vm.stopBroadcast();

        console.log("Counter deployed at:", address(counter));
        console.log("Transactions sent:  ", txCount);
    }
}
