# Connect your home

Home Assistant runs on the Pi in the assembled Astro. For a DIY build with Raspberry Pi OS, follow the official [Home Assistant Container installation for Raspberry Pi](https://www.home-assistant.io/installation/raspberrypi-other/). The container can run alongside the graphical Astro Face interface. The [Astro Face setup guide](../software/README.md) explains its separate connection for sensor readings, timers and optional camera views.

OpenClaw can run on that same Pi or on another machine. Its gateway and the language model it uses are separate choices. A Pi-hosted gateway can call a cloud model with your credentials or use a compatible model server on your network. Pairing steps are in the software guide.

## Give your agent access to selected devices

1. On your Home Assistant instance, add the integrations for your devices. Test a light, thermostat or scene in Home Assistant first. The [directory](https://www.home-assistant.io/integrations/) lists devices, services and protocols. Some need a bridge, radio adapter or cloud account.
2. [Expose the entities](https://www.home-assistant.io/voice_control/voice_remote_expose_devices/) you want the assistant to reach. Start with a single light. Scenes and [scripts you expose](https://www.home-assistant.io/voice_control/exposing_scripts_to_llms/) can combine several supported actions.
3. Set up Home Assistant’s [Model Context Protocol integration](https://www.home-assistant.io/integrations/mcp_server/). Use the individual **Device control** URL ending in `/api/mcp/assist` for the agent. The main administrative endpoint can grant much broader access. Keep this service inside your trusted network.
4. From the OpenClaw gateway, use **Settings → MCP → Add server**, choose **Streamable HTTP** and enter the Device control URL reachable from that gateway. Configure OAuth and sign in as the Home Assistant user intended for the connection. For a remote gateway, use a trusted HTTPS connection to the Pi. See the [OpenClaw MCP guide](https://docs.openclaw.ai/tools/mcp) for its supported authentication and troubleshooting options.
5. Verify the connection with `openclaw mcp doctor home --probe` if you named it `home`. Confirm the available tools, then try a harmless action such as turning your exposed lamp on and off. Confirm the result in Home Assistant.

A temperature sensor can report a reading. A dimmable light can change brightness. A thermostat can accept the modes and temperatures its integration supports. Exposing an entity does not give it new capabilities. An offline model does not make an accessory that depends on its vendor’s cloud work offline.

This is a configuration guide. The repository’s automated tests use synthetic gateways and fixtures. Always test your own devices before depending on an automation.
