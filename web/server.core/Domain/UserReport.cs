using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace server.core.Domain;

/// <summary>A user's saved state for one report (e.g. the staffing list what-if), stored as an opaque JSON document.</summary>
public class UserReport
{
    public Guid UserId { get; set; }

    /// <summary>Report identifier, e.g. "staffing_list".</summary>
    [Required, MaxLength(50)]
    public string ReportId { get; set; } = "";

    [Required]
    public string Json { get; set; } = "";

    public DateTime UpdatedAt { get; set; }

    internal static void OnModelCreating(ModelBuilder modelBuilder)
    {
        var entity = modelBuilder.Entity<UserReport>();
        entity.HasKey(r => new { r.UserId, r.ReportId });
        entity.HasOne<User>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
