"""MTools: small, local ComfyUI interface tools."""

WEB_DIRECTORY = "./web"
from .branch_execution import BranchExecutionExtension

async def comfy_entrypoint():
    return BranchExecutionExtension()
