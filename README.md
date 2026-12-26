# MTools for ComfyUI

I built MTools to take a few repetitive clicks out of my own ComfyUI workflows. It's a small collection of tools I reach for when I want to run one branch, route a MiniMax H3 Studio pass, or tidy up a busy canvas. I put them here in case they make your workflows a little smoother too.

[Installation](#installation) · [Branch Execution](#branch-execution) · [H3 Studio Pass Flags](#h3-studio-pass-flags) · [Keep Behind](#keep-behind) · [Settings](#settings)

## Installation

Clone this repository from your ComfyUI installation folder, then restart ComfyUI and refresh the browser.

```sh
git clone https://github.com/maisamh80/MTools.git custom_nodes/MTools
```

MTools uses ComfyUI's V3 node API and needs no additional Python packages. Keep Behind targets ComfyUI frontend 1.61.13 and supports both the classic canvas and Nodes 2.0.

## Branch Execution

![Branch Execution connected to a video output in ComfyUI](docs/images/MTools-Branch-Execution.png)

Add **Branch Execution** from the **MTools** node category. Connect any output socket on the node you want to run to **target**, then click **Run**.

ComfyUI runs the target and its upstream dependencies, reusing valid cached results when available. You can target a processing node or an output node, such as a preview or video save. The elapsed timer and **Cancel Execution** button appear while the branch job is active. The regular ComfyUI queue button still runs the workflow as usual.

## H3 Studio Pass Flags

![H3 Studio's latent output connected to the trigger input of H3 Studio Pass Flags](docs/images/MTools-H3-Studio-Pass-Flags.png)

Connect a workflow output to **trigger** to place this node after that step. The node captures the H3 Studio settings when the job is queued and returns two integer flags for downstream routing.

| Output | When it returns `1` |
| --- | --- |
| `upscale_enabled` | Upscale is enabled in H3 Studio. |
| `derope_enabled` | De-RoPE is enabled in H3 Studio and Upscale is off. |

Each flag returns `0` otherwise. If the workflow contains multiple H3 Studio nodes, open **Show advanced inputs** and set **studio_node_id** to the studio you want to read.

## Keep Behind

![The MTools Keep Behind option in the context menu of an overlapping node](docs/images/MTools-Keep-Behind.png)

Right-click a node and choose **MTools: Keep Behind** to keep it behind unmarked nodes when they overlap. Select the same menu item again to turn it off for that node. Save the workflow to retain the mark. The setting affects visual stacking only.

## Settings

![The MTools settings panel with execution sounds, volume, and the Keep Behind toggle](docs/images/MTools-Settings.png)

Open **Settings → MTools** to configure branch notifications and canvas stacking.

| Option | What it controls |
| --- | --- |
| **Enable Execution Sounds** | Turns Branch Execution notifications on or off. Sounds are off by default. |
| **Finish Execution Sound** | Plays when the branch finishes successfully. The default is **Bright Chime**. |
| **Cancel Execution Sound** | Plays when the branch is cancelled. The default is **Soft Landing**. Select **Off** to silence cancellation only. |
| **Execution Sound Volume** | Sets playback and preview volume from 0% to 100%. The default is 80%. |
| **Enable Keep Behind** | Turns visual stacking enforcement on or off across the canvas. It is enabled by default. |

Choose **Bright Chime**, **Crystal Tap**, or **Soft Landing** to hear a preview. Failed branch runs do not play an execution tone.

## Help

### Run only the branch you need

To regenerate a preview or save only the final video, connect an output from that preview or save node to **target**. Click **Run** on **Branch Execution**. You can add a separate Branch Execution node for each task you run frequently.

- **Run cannot find the target:** Check that the cable connects an output socket to **target** and that both nodes are enabled. The target needs an output socket even when it is a save or preview node.
- **The target is inside a reused subgraph:** Put Branch Execution in the parent graph and connect the output of the specific subgraph instance you want to run.
- **The branch finishes immediately:** ComfyUI may have reused valid cached results. Change an input if you need to run the affected part again.

### Use the Studio flags in a workflow

Connect an H3 Studio output, such as **latent**, to **trigger**. Connect **upscale_enabled** and **derope_enabled** to nodes that accept integer flags. For example, an integer switch can use `upscale_enabled` to select the upscale path when the value is `1`. Set the Studio mode before clicking Run. Changing it while a job is queued applies to a subsequent run.

If the flags report an ambiguous studio, enter its node ID in **studio_node_id**. If the Studio state is missing after an update, save the workflow and refresh the browser.

### Check sound and canvas settings

- **No sound on finish or cancel:** Turn on **Enable Execution Sounds**, raise **Execution Sound Volume**, and preview a tone from the menu. For cancellation, make sure **Cancel Execution Sound** is set to a tone.
- **An overlapping node comes forward:** Check **Enable Keep Behind**, confirm the check mark in the node's context menu, and save the workflow.

<details>
<summary>Feature illustrations</summary>

![Branch Execution illustration](docs/images/branch-execution.webp)

![H3 Studio Pass Flags illustration](docs/images/h3-studio-pass-flags.webp)

![Keep Behind illustration](docs/images/keep-behind.webp)

</details>
