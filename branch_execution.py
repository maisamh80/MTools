"""One visible selector and an execution-only sink; no routes or global patches."""
from comfy_api.latest import ComfyExtension, io
from .h3_flags import H3PassFlags


class BranchExecution(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="MToolsBranchExecution", display_name="Branch Execution", category="MTools",
            inputs=[io.AnyType.Input("target", optional=True, lazy=True,
                tooltip="Connect an output of the target node and press Run."),
                io.Boolean.Input("Run", default=False, socketless=True)],
            outputs=[],
            is_output_node=True,
            description="Run the connected node.",
        )

    @classmethod
    def check_lazy_status(cls, target=None, Run=False):
        return ["target"] if Run and target is None else []

    @classmethod
    def execute(cls, target=None, Run=False):
        return io.NodeOutput()


class BranchExecutionSink(io.ComfyNode):
    """Used only in a submitted prompt copy, never inserted into the saved graph."""
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="MToolsBranchExecutionSink", display_name="Branch Execution (internal)",
            category="MTools/internal", is_dev_only=True, is_output_node=True,
            inputs=[io.AnyType.Input("target")], outputs=[],
        )

    @classmethod
    def execute(cls, target):
        return io.NodeOutput()


class BranchExecutionExtension(ComfyExtension):
    async def get_node_list(self):
        return [BranchExecution, BranchExecutionSink,H3PassFlags]
