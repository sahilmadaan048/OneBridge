using System.Runtime.InteropServices;
using Microsoft.Skype.Bots.Media;

namespace TeamsMeetingAgent.Media;

/// <summary>
/// A single outbound audio frame for the meeting. The Skype media platform reads raw PCM from
/// unmanaged memory, so we copy the frame into a native buffer and free it on dispose. Each frame
/// carries a <see cref="AudioMediaBuffer.Timestamp"/> (100-ns ticks) the platform uses to schedule
/// playout, so successive frames play back smoothly even if sends jitter slightly.
/// </summary>
internal sealed class OutboundAudioFrame : AudioMediaBuffer
{
    private int _disposed;

    public OutboundAudioFrame(byte[] data, long timestamp)
    {
        var unmanaged = Marshal.AllocHGlobal(data.Length);
        Marshal.Copy(data, 0, unmanaged, data.Length);
        Data = unmanaged;
        Length = data.Length;
        Timestamp = timestamp;
    }

    protected override void Dispose(bool disposing)
    {
        if (Interlocked.Exchange(ref _disposed, 1) == 0 && Data != IntPtr.Zero)
        {
            Marshal.FreeHGlobal(Data);
        }
    }
}
